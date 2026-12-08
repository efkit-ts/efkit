import type { ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { MessagingAdapter } from "@efkit/messaging";
import type { DocumentAdapter } from "@efkit/schema";
import type { Scope } from "effect";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { JsonMessageCodec } from "@efkit/client";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Operation } from "@efkit/schema";
import { UseSchemaCli } from "@efkit/schema-cli";
import { asyncApiAdapter } from "@efkit/schema-cli/asyncapi";
import { openApiAdapter } from "@efkit/schema-cli/openapi";
import { UseApiDocument } from "@efkit/schema/extension";
import { Payload } from "@efkit/schema/messaging";
import { Cause, Deferred, Effect, Exit, Fiber, References, Schema } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { UseAsyncApi } from "../src/index.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(root: ModuleClass, test: (app: HttpApp) => Effect.Effect<void, unknown>) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const served = yield* Deferred.make<HttpApp, unknown>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
      });
      const application = createApplication(root).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      );
      const fiber = yield* Effect.forkScoped(application);
      const result = yield* Effect.exit(
        Effect.raceFirst(Deferred.await(served).pipe(Effect.flatMap(test)), Fiber.await(fiber)),
      );
      yield* Fiber.interrupt(fiber);
      const exit = yield* Fiber.await(fiber);
      if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
        return yield* Effect.failCause(exit.cause);
      }
      yield* result;
    }).pipe(Effect.scoped, Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

function send(app: HttpApp, path: string, headers?: Record<string, string>) {
  return Effect.scoped(
    app.pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        HttpServerRequest.fromWeb(
          new Request(`http://localhost${path}`, headers ? { headers } : undefined),
        ),
      ),
    ),
  );
}

function messagingAdapter(name: string) {
  const token = createToken<MessagingAdapter>(name);
  return {
    token,
    channels: ["orders"],
    codec: JsonMessageCodec,
    provider: {
      token,
      *use() {
        return { consume: () => Effect.succeed(Effect.never) };
      },
    },
  };
}

it("serves the wired AsyncAPI shorthand independently of the declaring module's HTTP prefix", async () => {
  @OnMessage("created")
  class Created {
    handle() {}
  }
  @Module()
  @UseMessaging({ adapter: messagingAdapter("prefix"), handlers: [Created] })
  @UseHttp({ handlers: [], server: { url: "/api/v1" } })
  @UseAsyncApi("/asyncapi")
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/asyncapi");
      expect(response.status).toBe(200);
      const body = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(body.asyncapi).toBe("3.0.0");
      expect(body.operations).toHaveProperty("Root.orders.Created");
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/api/v1/asyncapi")))).toBe(true);
    }),
  );
});

it("serves both adapters through the shared decorator using their default paths", async () => {
  @OnMessage("created")
  class Created {
    handle() {}
  }
  @Get("/hello")
  class Hello {
    handle() {
      return HttpServerResponse.text("hello");
    }
  }
  @Module()
  @UseMessaging({ adapter: messagingAdapter("both"), handlers: [Created] })
  @UseHttp({ handlers: [Hello] })
  @UseApiDocument({ adapter: asyncApiAdapter })
  @UseApiDocument({ adapter: openApiAdapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const asyncResponse = yield* send(app, "/asyncapi.json");
      const asyncDocument = yield* Effect.promise(() =>
        HttpServerResponse.toWeb(asyncResponse).json(),
      );
      expect(asyncDocument.asyncapi).toBe("3.0.0");
      expect(asyncDocument.operations).toHaveProperty("Root.orders.Created");
      const openResponse = yield* send(app, "/openapi.json");
      const openDocument = yield* Effect.promise(() =>
        HttpServerResponse.toWeb(openResponse).json(),
      );
      expect(openDocument.openapi).toBe("3.1.0");
      expect(openDocument.paths).toHaveProperty("/hello");
      expect(openDocument.paths["/openapi.json"].get.operationId).not.toBe(
        openDocument.paths["/asyncapi.json"].get.operationId,
      );
    }),
  );
});

it("serves the same selected and all-module documents as the CLI", async () => {
  @OnMessage("created")
  @Operation({ summary: "Order created" })
  @Payload(Schema.Struct({ name: Schema.String }))
  class Created {
    handle() {}
  }
  @OnMessage("cancelled")
  class Cancelled {
    handle() {}
  }
  @Module()
  @UseMessaging({ adapter: messagingAdapter("orders"), handlers: [Created] })
  class OrdersModule {}
  @Module()
  @UseMessaging({ adapter: messagingAdapter("other"), handlers: [Cancelled] })
  class OtherModule {}
  @Module()
  @UseModule(OrdersModule)
  @UseModule(OtherModule)
  @UseApiDocument({ path: "/orders.json", module: OrdersModule, adapter: asyncApiAdapter })
  @UseAsyncApi()
  class Root {}
  const out = await mkdtemp(join(tmpdir(), "efkit-asyncapi-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  @Module()
  @UseSchemaCli({ root: Root, out })
  class Cli {}
  try {
    for (const [module, path] of [
      ["orders", "/orders.json"],
      ["all", "/asyncapi.json"],
    ] as const) {
      await Effect.runPromise(
        createApplication(Cli).pipe(
          Effect.provideService(CliInvocation, {
            name: "test",
            version: "1",
            args: ["schema:generate", "--type=asyncapi", `--module=${module}`],
          }),
          Effect.provide(NodeServices.layer),
        ),
      );
      const expected = JSON.parse(await readFile(join(out, module, "asyncapi.json"), "utf8"));
      await withHttp(Root, (app) =>
        Effect.gen(function* () {
          const response = yield* send(app, path);
          expect(response.status).toBe(200);
          expect(response.headers["content-type"]).toContain("application/json");
          expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual(
            expected,
          );
        }),
      );
    }
  } finally {
    log.mockRestore();
    await rm(out, { recursive: true, force: true });
  }
});

it("reuses documents per application, adapter and selected module", async () => {
  const generate = vi.fn((...args: Parameters<DocumentAdapter["generate"]>) =>
    asyncApiAdapter.generate(...args),
  );
  const documentAdapter: DocumentAdapter = { generate };
  @OnMessage("first")
  class FirstHandler {
    handle() {}
  }
  @OnMessage("second")
  class SecondHandler {
    handle() {}
  }
  @Module()
  @UseMessaging({ adapter: messagingAdapter("first"), handlers: [FirstHandler] })
  class First {}
  @Module()
  @UseMessaging({ adapter: messagingAdapter("second"), handlers: [SecondHandler] })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  @UseApiDocument({ path: "/first", module: First, adapter: documentAdapter })
  @UseApiDocument({ path: "/second", module: Second, adapter: documentAdapter })
  class Root {}
  const request = (app: HttpApp) =>
    Effect.gen(function* () {
      const responses = yield* Effect.all([send(app, "/first"), send(app, "/first")], {
        concurrency: "unbounded",
      });
      const first = yield* Effect.promise(() => HttpServerResponse.toWeb(responses[0]!).text());
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(responses[1]!).text())).toBe(
        first,
      );
      expect(JSON.parse(first).operations).toHaveProperty("First.orders.FirstHandler");
      expect(JSON.parse(first).operations).not.toHaveProperty("Second.orders.SecondHandler");
      const second = yield* send(app, "/second");
      const body = yield* Effect.promise(() => HttpServerResponse.toWeb(second).json());
      expect(body.operations).toHaveProperty("Second.orders.SecondHandler");
      expect(body.operations).not.toHaveProperty("First.orders.FirstHandler");
      yield* send(app, "/first");
    });
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(2);
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(4);
});

it("passes the resolved application composition snapshot to the adapter", async () => {
  const Input = createToken<string>("test/asyncapi-input");
  @OnMessage("created")
  class Created {
    handle() {}
  }
  @Module()
  @UseMessaging({ adapter: messagingAdapter("configured"), handlers: [Created] })
  class Configured {
    static configure() {
      return {
        module: Configured,
        options: function* () {
          return { value: yield* serviceKey(Input) };
        },
      };
    }
  }
  const generate = vi.fn((...args: Parameters<DocumentAdapter["generate"]>) =>
    asyncApiAdapter.generate(...args),
  );
  @Module()
  @UseLayer(Input, "resolved")
  @UseModule(Configured.configure())
  @UseApiDocument({ path: "/asyncapi.json", module: Configured, adapter: { generate } })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/asyncapi.json");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(document.operations).toHaveProperty("Configured.orders.Created");
    }),
  );
  const graph = generate.mock.calls[0]![0];
  expect(graph.uses.find((use) => use.module === Configured)?.options).toEqual({
    value: "resolved",
  });
  expect(generate.mock.calls[0]![1]).toBe(Configured);
});

it("does not cache generation or serialization failures", async () => {
  let calls = 0;
  const documentAdapter: DocumentAdapter = {
    async generate() {
      calls++;
      if (calls === 1) {
        throw new Error("generation failed");
      }
      if (calls === 2) {
        return { invalid: 1n };
      }
      return { ok: true };
    },
  };
  @Module()
  @UseApiDocument({ path: "/asyncapi.json", adapter: documentAdapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/asyncapi.json")))).toBe(true);
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/asyncapi.json")))).toBe(true);
      const response = yield* send(app, "/asyncapi.json");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
        ok: true,
      });
      yield* send(app, "/asyncapi.json");
      expect(calls).toBe(3);
    }),
  );
});

it("rejects unknown modules and modules without messaging declarations", async () => {
  @Module()
  class Missing {}
  @Module()
  class Empty {}
  @Module()
  @UseModule(Empty)
  @UseApiDocument({ path: "/missing", module: Missing, adapter: asyncApiAdapter })
  @UseApiDocument({ path: "/empty", module: Empty, adapter: asyncApiAdapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/missing")))).toBe(true);
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/empty")))).toBe(true);
    }),
  );
});

it("applies HTTP middleware to generated and cached documents", async () => {
  const denied = new Error("forbidden");
  const generate = vi.fn(() => ({ ok: true }));
  @Middleware()
  class Guard {
    @OnStage(HttpRequestLifecycle, "guard")
    authorize(context: HttpEventContext) {
      if (context.request.headers["x-allowed"] !== "yes") {
        throw denied;
      }
    }
  }
  @Module()
  @UseApiDocument({ path: "/asyncapi.json", adapter: { generate }, middleware: [Guard] })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const forbidden = yield* Effect.exit(send(app, "/asyncapi.json"));
      expect(Exit.isFailure(forbidden) && Cause.squash(forbidden.cause)).toBe(denied);
      expect(generate).not.toHaveBeenCalled();
      yield* send(app, "/asyncapi.json", { "x-allowed": "yes" });
      const cachedForbidden = yield* Effect.exit(send(app, "/asyncapi.json"));
      expect(Exit.isFailure(cachedForbidden) && Cause.squash(cachedForbidden.cause)).toBe(denied);
      expect(generate).toHaveBeenCalledTimes(1);
    }),
  );
});
