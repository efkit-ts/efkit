import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  Body,
  Controller,
  HttpCode,
  Module,
  Post,
  UseGuards,
  UseInterceptors,
  UsePipes,
} from "@nestjs/common";
import { ModuleRef, NestFactory } from "@nestjs/core";
import { EventPattern, GrpcMethod, Payload, Server, Transport } from "@nestjs/microservices";
import { ExpressAdapter } from "@nestjs/platform-express";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { WsAdapter } from "@nestjs/platform-ws";
import { MessageBody, SubscribeMessage, WebSocketGateway } from "@nestjs/websockets";
import express from "express";
import { ClsModule, ClsService } from "nestjs-cls";
import { isObservable, lastValueFrom, tap } from "rxjs";
import { NestScope } from "./nest-scope.js";
import { workload } from "./workload.js";
import type { NestInterceptor } from "@nestjs/common";
import type { CustomTransportStrategy } from "@nestjs/microservices";
import type { AddressInfo } from "node:net";
import type { ServerResponse } from "node:http";
import type { Application, Cell, RecordBytes, Work } from "./workload.js";

class MockServer extends Server implements CustomTransportStrategy {
  constructor(private readonly scope: NestScope) {
    super();
  }
  listen(ready: () => void) {
    ready();
  }
  close() {}
  on() {}
  unwrap<T>(): T {
    throw new Error("No underlying broker");
  }
  deliver(record: RecordBytes) {
    return this.scope.run(async ({ resources }) => {
      try {
        const { event, data } = workload.decode(record.value);
        const handler = this.getHandlerByPattern(event);
        assert(handler, `No consumer for ${event}`);
        const result: unknown = await handler(data, record);
        if (isObservable(result)) {
          await lastValueFrom(result, { defaultValue: undefined });
        }
      } finally {
        resources.dispose();
      }
    });
  }
}

class ScopedWsAdapter extends WsAdapter {
  constructor(
    app: object,
    private readonly scope: NestScope,
  ) {
    super(app, { maxPayload: workload.wsFrameLimit, maxConcurrentMessages: 1 });
  }

  override bindMessageHandler(...args: Parameters<WsAdapter["bindMessageHandler"]>) {
    return this.scope.stream(() => super.bindMessageHandler(...args));
  }
}

function installHttpContext(adapter: ExpressAdapter | FastifyAdapter, scope: NestScope) {
  const run = (query: unknown, response: ServerResponse, next: () => void, id?: string) =>
    scope.run(
      ({ resources }) => {
        const close = () => resources.dispose();
        response.once("finish", close);
        response.once("close", close);
        next();
      },
      id,
      query,
    );
  if (adapter instanceof FastifyAdapter) {
    adapter
      .getInstance()
      .addHook("onRequest", (request, reply, next) =>
        run(request.query, reply.raw, next, request.id),
      );
  } else {
    adapter.use((request: { query: unknown }, reply: ServerResponse, next: () => void) =>
      run(request.query, reply, next),
    );
  }
}

function entrypoint(cell: Cell, work: Work, scope: NestScope) {
  const audit = work.contextAudit;
  class Handler {
    invoke(input?: unknown) {
      const value = work.handle(input);
      const result = cell.transport === "Messaging" ? undefined : value;
      if (audit.active) {
        const operation = scope.current();
        assert(operation, "Nest handler has no operation scope");
        if (cell.transport === "HTTP") {
          assert.equal((operation.query as { trial?: string })?.trial, workload.query.trial);
        }
        operation.resources.defer(() => audit.release(operation.id));
        return audit.arrive(operation.id, operation.store, operation.parent).then(() => {
          assert.equal(scope.current(), operation, "Nest lost operation context after await");
          return result;
        });
      }
      return result;
    }
  }
  const target = Handler.prototype;
  const key = "invoke";
  const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
  switch (cell.transport) {
    case "HTTP":
      Controller()(Handler);
      Post(workload.path)(target, key, descriptor);
      HttpCode(200)(target, key, descriptor);
      if (cell.profile !== "Bare") {
        Body()(target, key, 0);
      }
      break;
    case "WebSocket":
      WebSocketGateway({ path: workload.path, perMessageDeflate: false })(Handler);
      SubscribeMessage(workload.event)(target, key, descriptor);
      MessageBody()(target, key, 0);
      break;
    case "gRPC":
      Controller()(Handler);
      GrpcMethod("Dispatch", "Invoke")(target, key, descriptor);
      Payload()(target, key, 0);
      break;
    case "Messaging":
      Controller()(Handler);
      EventPattern(workload.event)(target, key, descriptor);
      Payload()(target, key, 0);
      break;
  }
  return Handler;
}

function attach(Handler: ReturnType<typeof entrypoint>, work: Work) {
  const guards = [];
  const pipes = [];
  const interceptors: NestInterceptor[] = [];
  for (const { stage, name } of work.hooks) {
    if (stage === "guard") {
      guards.push({
        canActivate: () => {
          work.hit(name);
          return true;
        },
      });
    } else if (stage === "validate") {
      pipes.push({
        transform: (value: unknown) => {
          work.hit(name);
          return value;
        },
      });
    } else {
      interceptors.push({
        intercept: (_context, next) => next.handle().pipe(tap(() => work.hit(name))),
      });
    }
  }
  const target = Handler.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(target, "invoke")!;
  if (guards.length) {
    UseGuards(...guards)(target, "invoke", descriptor);
  }
  if (pipes.length) {
    UsePipes(...pipes)(target, "invoke", descriptor);
  }
  if (interceptors.length) {
    UseInterceptors(...interceptors.reverse())(target, "invoke", descriptor);
  }
}

function expressAdapter() {
  const instance = express();
  instance.disable("x-powered-by");
  instance.disable("etag");
  instance.set("case sensitive routing", true);
  instance.set("strict routing", true);
  return new ExpressAdapter(instance);
}

export async function startNest(cell: Cell, work: Work, rpcPort?: number): Promise<Application> {
  const scope = new NestScope();
  const adapter =
    cell.stack === "Nest/Fastify"
      ? new FastifyAdapter({
          skipMiddie: true,
          bodyLimit: workload.httpBodyLimit,
          requestIdHeader: false,
          genReqId: () => randomUUID(),
        })
      : expressAdapter();
  const Handler = entrypoint(cell, work, scope);
  const websocket = cell.transport === "WebSocket";
  attach(Handler, work);
  UseInterceptors({
    intercept: (_context, next) =>
      cell.transport === "HTTP"
        ? scope.finish(() => next.handle())
        : scope.stream(() => next.handle()),
  } satisfies NestInterceptor)(Handler);
  class Root {}
  Module({
    imports: [ClsModule.forRoot()],
    controllers: websocket ? [] : [Handler],
    providers: [
      ...(websocket ? [Handler] : []),
      ...work.providers.map(({ token, value }) => ({ provide: token, useValue: value })),
    ],
  })(Root);
  const parse = cell.transport === "HTTP" && cell.profile !== "Bare";
  if (adapter instanceof FastifyAdapter) {
    const server = adapter.getInstance();
    if (!parse) {
      server.removeAllContentTypeParsers();
    } else {
      server.removeContentTypeParser("text/plain");
    }
  }
  if (cell.transport === "HTTP") {
    installHttpContext(adapter, scope);
  }
  const app = await NestFactory.create(Root, adapter, {
    logger: false,
    bodyParser: false,
    abortOnError: false,
  });
  const close = () => app.close();
  try {
    scope.bind(app.get(ClsService));
    const modules = app.select(Root).get(ModuleRef, { strict: true });
    work.bind((token) => modules.get(token));
    if (cell.transport === "HTTP" || websocket) {
      if (parse && adapter instanceof ExpressAdapter) {
        adapter.useBodyParser("json", false, { limit: workload.httpBodyLimit, inflate: false });
      }
      if (websocket) {
        app.useWebSocketAdapter(new ScopedWsAdapter(app, scope));
      }
      const server = await app.listen(0, workload.host);
      return { port: (server.address() as AddressInfo).port, close };
    }
    if (cell.transport === "gRPC") {
      assert(rpcPort);
      const rpc = app.connectMicroservice({
        transport: Transport.GRPC,
        options: {
          url: `${workload.host}:${rpcPort}`,
          package: "benchmark",
          protoPath: workload.proto,
        },
      });
      await rpc.listen();
      return { port: rpcPort, close };
    }
    const mock = new MockServer(scope);
    const service = app.connectMicroservice({ strategy: mock });
    await service.listen();
    return { close, deliver: (record: RecordBytes) => mock.deliver(record) };
  } catch (error) {
    await close();
    throw error;
  }
}
