import type { NestInterceptor } from "@nestjs/common";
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
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { ClsModule, ClsService } from "nestjs-cls";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tap } from "rxjs";
import type { Application, Cell, Work } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { NestScope } from "./nest-scope.js";
import { workload } from "./workload.js";

function installHttpContext(adapter: FastifyAdapter, scope: NestScope) {
  adapter.getInstance().addHook("onRequest", (request, reply, next) =>
    scope.run(
      ({ resources }) => {
        const close = () => resources.dispose();
        reply.raw.once("finish", close);
        reply.raw.once("close", close);
        next();
      },
      request.id,
      request.query,
    ),
  );
}

function invokeBody(work: Work, scope: NestScope) {
  const audit = work.contextAudit;
  return (input?: unknown) => {
    const result = work.handle(input);
    if (audit.active) {
      const operation = scope.current();
      assert(operation, "Nest handler has no operation scope");
      assert.equal((operation.query as { trial?: string })?.trial, workload.query.trial);
      operation.resources.defer(() => audit.release(operation.id));
      return audit.arrive(operation.id, operation.store, operation.parent).then(() => {
        assert.equal(scope.current(), operation, "Nest lost operation context after await");
        return result;
      });
    }
    return result;
  };
}

// One class holding every handler: a single controller with N decorated
// methods is the idiomatic "many handlers" shape in Nest.
function entrypoint(cell: Cell, work: Work, scope: NestScope, names: readonly string[]) {
  class Handler {} // NOSONAR: an empty handler is the baseline
  const target = Handler.prototype;
  Controller()(Handler);
  const keys = names.map((_, index) => `invoke${index}`);
  for (const [index, route] of names.entries()) {
    const key = keys[index]!;
    // Route decorators store metadata on the method function itself, so each
    // method needs its own function, not a shared reference.
    Object.defineProperty(target, key, {
      value: invokeBody(work, scope),
      writable: true,
      enumerable: false,
      configurable: true,
    });
    const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
    Post(route as never)(target, key, descriptor);
    HttpCode(200)(target, key, descriptor);
    if (cell.profile !== "Bare") {
      Body()(target, key, 0);
    }
  }
  return { Handler, keys };
}

function attach(
  Handler: ReturnType<typeof entrypoint>["Handler"],
  work: Work,
  keys: readonly string[],
) {
  const guards: { canActivate(): boolean }[] = [];
  const pipes: { transform(value: unknown): unknown }[] = [];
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

export async function startNest(cell: Cell, work: Work): Promise<Application> {
  const scope = new NestScope();
  const adapter = new FastifyAdapter({
    skipMiddie: true,
    bodyLimit: workload.httpBodyLimit,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
  });
  const parse = cell.profile !== "Bare";
  const server = adapter.getInstance();
  if (!parse) {
    server.removeAllContentTypeParsers();
  } else {
    server.removeContentTypeParser("text/plain");
  }
  installHttpContext(adapter, scope);
  const names = cell.events
    ? Array.from({ length: cell.events.count }, (_, index) =>
        eventBatches.names(cell.events!).name(index),
      )
    : [workload.path];
  const { Handler: Entrypoint, keys } = entrypoint(cell, work, scope, names);
  attach(Entrypoint, work, keys);
  UseInterceptors({
    intercept: (_context, next) => scope.finish(() => next.handle()),
  } satisfies NestInterceptor)(Entrypoint);
  class Root {} // NOSONAR: an empty module is the baseline
  Module({
    imports: [ClsModule.forRoot()],
    controllers: [Entrypoint],
  })(Root);
  const app = await NestFactory.create(Root, adapter, {
    logger: false,
    bodyParser: false,
    abortOnError: false,
  });
  const close = () => app.close();
  try {
    scope.bind(app.get(ClsService));
    const server = await app.listen(0, workload.host);
    return { port: (server.address() as AddressInfo).port, close };
  } catch (error) {
    await close();
    throw error;
  }
}
