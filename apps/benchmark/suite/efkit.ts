import type { EventContext, HandlerClass } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { CurrentLifecycleContext } from "@efkit/core/runtime";
import { Middleware, OnStage, UseEvents } from "@efkit/events";
import { HttpRequestLifecycle as RouteLifecycle, Post, UseHttp } from "@efkit/http";
import { Payload } from "@efkit/schema/http";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import assert from "node:assert/strict";
import type { Application, Cell, Work } from "./workload.js";
import { eventBatches } from "./event-batch.js";
import { runEfkit } from "./run-efkit.js";
import { workload } from "./workload.js";

function middleware(work: Work) {
  return work.hooks.map(({ stage, name }) => {
    @Middleware()
    class Hook {
      @OnStage(RouteLifecycle, stage)
      run() {
        work.hit(name);
      }
    }

    return Hook;
  });
}

function verifyOperation<A>(work: Work, context: EventContext<unknown>, result: A) {
  const audit = work.contextAudit;
  return Effect.gen(function* () {
    const active = yield* CurrentLifecycleContext;
    assert.equal(active, context, "Efkit handler has no active operation scope");
    const id = context.event.id;
    yield* Effect.addFinalizer(() => Effect.sync(() => audit.release(id)));
    const parent = context.parent;
    yield* Effect.promise(() =>
      audit.arrive(
        id,
        context.store,
        parent && {
          id: context.event.causationid ?? "",
          store: parent.store,
        },
      ),
    );
    assert.equal(
      yield* CurrentLifecycleContext,
      active,
      "Efkit lost operation context after await",
    );
    return result;
  });
}

function http(work: Work, cell: Cell) {
  @Post(workload.path)
  class Route {
    handle(context: HttpEventContext<{ body?: unknown }>) {
      const response = HttpServerResponse.jsonUnsafe(work.handle(context.payload?.body));
      return work.contextAudit.active
        ? Effect.gen(function* () {
            const query = yield* HttpServerRequest.ParsedSearchParams;
            assert.equal(query.trial, workload.query.trial);
            return yield* verifyOperation(work, context, response);
          })
        : response;
    }
  }
  if (cell.profile !== "Bare") {
    Payload({ body: Schema.Unknown })(Route);
  }
  return UseHttp({ handlers: [Route], responseValidation: false });
}

/**
 * Event-count fixtures: N declared HTTP routes in one mix behind the
 * same audited handler shape as the published workload. The map mix declares
 * literal routes; the pattern mix declares parameterized routes.
 */
function batchHandlers(cell: Cell, work: Work): readonly HandlerClass[] {
  const batch = cell.events!;
  const { name } = eventBatches.names(batch);
  const audit = work.contextAudit;
  return Array.from({ length: batch.count }, (_, index) => {
    class Route {
      handle(context: HttpEventContext<{ body?: unknown }>) {
        const response = HttpServerResponse.jsonUnsafe(work.handle(context.payload?.body));
        return audit.active ? verifyOperation(work, context, response) : response;
      }
    }
    Post(name(index) as HttpRouter.PathInput)(Route);
    return Route;
  });
}

export async function startEfkit(cell: Cell, work: Work): Promise<Application> {
  const ready = Promise.withResolvers<{ port: number }>();
  let port = 0;
  @Module()
  class Root {
    onStartupReady() {
      return Effect.gen(function* () {
        const { address } = Option.getOrThrow(yield* Effect.serviceOption(HttpServer.HttpServer));
        assert(address._tag !== "UnixPathAddress");
        port = address.port;
      });
    }

    onApplicationExecute() {
      return Effect.gen(function* () {
        ready.resolve({ port });
        return yield* Effect.never;
      });
    }
  }
  if (cell.events) {
    UseHttp({ handlers: batchHandlers(cell, work) })(Root);
  } else {
    http(work, cell)(Root);
  }
  UseEvents({ middleware: middleware(work) })(Root);

  const platform =
    "bun" in process.versions
      ? (await import("@effect/platform-bun/BunHttpServer")).layer({
          hostname: workload.host,
          port: 0,
          disablePreemptiveShutdown: true,
        })
      : (await import("@efkit/http-uws")).layer({ host: workload.host, port: 0 });
  const { value, close } = await runEfkit(
    createApplication(Root).pipe(
      Effect.provide(Layer.merge(Logger.layer([]), platform)),
      Effect.provideService(HttpRouter.RouterConfig, {
        caseSensitive: true,
        ignoreTrailingSlash: false,
      }),
      Effect.provideService(
        HttpIncomingMessage.MaxBodySize,
        ByteSize.bytes(workload.httpBodyLimit),
      ),
    ),
    ready.promise,
  );
  try {
    assert(value.port);
    return { port: value.port, close };
  } catch (error) {
    await close();
    throw error;
  }
}
