import type { NestInterceptor } from "@nestjs/common";
import type { CustomTransportStrategy } from "@nestjs/microservices";
import type { ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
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
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isObservable, lastValueFrom, tap } from "rxjs";
import type { Application, Cell, RecordBytes, Work } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { NestScope } from "./nest-scope.js";
import { workload } from "./workload.js";

class MockServer extends Server implements CustomTransportStrategy {
  constructor(private readonly scope: NestScope) {
    super();
  }
  listen(ready: () => void) {
    ready();
  }
  close() {} // NOSONAR: no broker to close
  on() {} // NOSONAR: no broker to listen on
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

function invokeBody(cell: Cell, work: Work, scope: NestScope) {
  const audit = work.contextAudit;
  return (input?: unknown) => {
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
  };
}

// One class holding every handler: a single gateway/controller with N
// decorated methods is the idiomatic "many handlers" shape in Nest, and keeps
// one connection listener instead of one gateway per event.
function entrypoint(
  cell: Cell,
  work: Work,
  scope: NestScope,
  names: readonly (string | undefined)[],
) {
  class Handler {} // NOSONAR: an empty handler is the baseline
  const target = Handler.prototype;
  const keys = names.map((name, index) => `invoke${index}`);
  for (const [index, batchName] of names.entries()) {
    const key = keys[index]!;
    // Route decorators store metadata on the method function itself, so each
    // method needs its own function, not a shared reference.
    Object.defineProperty(target, key, {
      value: invokeBody(cell, work, scope),
      writable: true,
      enumerable: false,
      configurable: true,
    });
    const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
    switch (cell.transport) {
      case "HTTP":
        Controller()(Handler);
        Post((batchName ?? workload.path) as never)(target, key, descriptor);
        HttpCode(200)(target, key, descriptor);
        if (cell.profile !== "Bare") {
          Body()(target, key, 0);
        }
        break;
      case "WebSocket":
        WebSocketGateway({ path: workload.path, perMessageDeflate: false })(Handler);
        SubscribeMessage(batchName ?? workload.event)(target, key, descriptor);
        MessageBody()(target, key, 0);
        break;
      case "gRPC":
        Controller()(Handler);
        GrpcMethod("Dispatch", batchName ?? "Invoke")(target, key, descriptor);
        Payload()(target, key, 0);
        break;
      case "Messaging":
        Controller()(Handler);
        EventPattern(batchName ?? workload.event)(target, key, descriptor);
        Payload()(target, key, 0);
        break;
    }
  }
  return { Handler, keys };
}

function attach(
  Handler: ReturnType<typeof entrypoint>["Handler"],
  work: Work,
  keys: readonly string[],
) {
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
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
    if (guards.length) {
      UseGuards(...guards)(target, key, descriptor);
    }
    if (pipes.length) {
      UsePipes(...pipes)(target, key, descriptor);
    }
    if (interceptors.length) {
      UseInterceptors(...interceptors.toReversed())(target, key, descriptor);
    }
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
  const websocket = cell.transport === "WebSocket";
  // Event-count batches register one handler per event, exactly like the
  // published single-handler cells; HTTP/WS/gRPC/messaging differ only in
  // the decorated route, event or method name.
  // Batch handler keys: HTTP registers the route (`:id` parameterized for
  // the pattern mix), gRPC the generated method, and ws/messaging register
  // the concrete event name the client dispatches — Nest matches exactly,
  // so its "pattern" rows measure N exact handlers against our trie.
  const names = cell.events
    ? Array.from({ length: cell.events.count }, (_, index) => {
        const naming = eventBatches.names(cell.events!, cell.transport);
        return cell.transport === "HTTP" || cell.transport === "gRPC"
          ? naming.name(index)
          : naming.key(index);
      })
    : [undefined];
  const { Handler: Entrypoint, keys } = entrypoint(cell, work, scope, names);
  attach(Entrypoint, work, keys);
  UseInterceptors({
    intercept: (_context, next) =>
      cell.transport === "HTTP"
        ? scope.finish(() => next.handle())
        : scope.stream(() => next.handle()),
  } satisfies NestInterceptor)(Entrypoint);
  class Root {} // NOSONAR: an empty module is the baseline
  Module({
    imports: [ClsModule.forRoot()],
    controllers: websocket ? [] : [Entrypoint],
    providers: [
      ...(websocket ? [Entrypoint] : []),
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
      // Batch cells load the same deterministic N-method proto the client
      // generates; the published matrix keeps the checked-in single-method
      // proto.
      const protoPath = cell.events
        ? join(mkdtempSync(join(tmpdir(), "bench-proto-")), "batch.proto")
        : workload.proto;
      if (cell.events) {
        writeFileSync(protoPath, workload.protoText(cell.events.count));
      }
      const rpc = app.connectMicroservice({
        transport: Transport.GRPC,
        options: {
          url: `${workload.host}:${rpcPort}`,
          package: "benchmark",
          protoPath,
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
