import type { ModuleClass } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { MessagingAdapter } from "@efkit/messaging";
import type { Scope } from "effect";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { EventModule, MessageLifecycle, Middleware, OnStage } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { MessagingModule, OnMessage, UseMessaging } from "@efkit/messaging";
import { Operation } from "@efkit/schema";
import { UseSchemaCli } from "@efkit/schema-cli";
import { Response } from "@efkit/schema/http";
import { Payload } from "@efkit/schema/messaging";
import { Cause, Deferred, Effect, Exit, Fiber, References, Schema } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { TestClock } from "effect/testing";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { ApiAdapter } from "../src/index.js";
import { UseAsyncApi } from "../src/asyncapi.js";
import { UseDocumentsApi } from "../src/index.js";
import { UseOpenApi } from "../src/openapi.js";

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

it("serves the same selected module document as the CLI", async () => {
  @Get("/users/:id")
  @Response(200, Schema.Struct({ name: Schema.String }))
  class Find {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }
  @Module()
  @UseHttp({ handlers: [Find] })
  class UsersModule {}
  @Module()
  @UseModule(UsersModule)
  @UseOpenApi("/openapi.json")
  class Root {}
  const out = await mkdtemp(join(tmpdir(), "efkit-openapi-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  @Module()
  @UseSchemaCli({ root: Root, out })
  class Cli {}
  try {
    await Effect.runPromise(
      createApplication(Cli).pipe(
        Effect.provideService(CliInvocation, {
          name: "test",
          version: "1",
          args: ["schema:generate", "--type=openapi", "--module=users"],
        }),
        Effect.provide(NodeServices.layer),
      ),
    );
    const expected = JSON.parse(await readFile(join(out, "users/http.openapi.json"), "utf8"));
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/openapi.json");
        expect(response.status).toBe(200);
        expect(response.headers["content-type"]).toContain("application/json");
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual(
          expected,
        );
      }),
    );
  } finally {
    log.mockRestore();
    await rm(out, { recursive: true, force: true });
  }
});

it("reuses successful documents without expiry and isolates applications and endpoints", async () => {
  const adapter = createToken<ApiAdapter>("test/documents");
  const generate = vi.fn<ApiAdapter["generate"]>((docs, base) => ({
    ...base,
    paths: docs.http.map(({ path }) => path).sort(),
    graph: "graph" in docs,
  }));
  @Get("/a")
  class A {
    handle() {
      return HttpServerResponse.text("a");
    }
  }
  @Get("/b")
  class B {
    handle() {
      return HttpServerResponse.text("b");
    }
  }
  @Module()
  @UseHttp({ handlers: [A] })
  class First {}
  @Module()
  @UseHttp({ handlers: [B] })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  @UseLayer({ token: adapter, use: { generate } })
  @UseDocumentsApi({ path: "/first.json", baseSpecs: { label: "first" }, adapter })
  @UseDocumentsApi({ path: "/second.json", baseSpecs: { label: "second" }, adapter })
  class Root {}

  const request = (app: HttpApp) =>
    Effect.gen(function* () {
      const first = yield* send(app, "/first.json");
      yield* TestClock.adjust("365 days");
      const again = yield* send(app, "/first.json");
      const second = yield* send(app, "/second.json");
      const firstBody = yield* Effect.promise(() => HttpServerResponse.toWeb(first).text());
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(again).text())).toBe(firstBody);
      expect(JSON.parse(firstBody)).toEqual({ label: "first", paths: ["/a", "/b"], graph: false });
      const secondBody = yield* Effect.promise(() => HttpServerResponse.toWeb(second).json());
      expect(secondBody).toEqual({ label: "second", paths: ["/a", "/b"], graph: false });
    }).pipe(Effect.provide(TestClock.layer()));
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(2);
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(4);
});

it("retries generation and serialization failures instead of caching them", async () => {
  let calls = 0;
  const adapter = createToken<ApiAdapter>("test/retry");
  const implementation: ApiAdapter = {
    generate() {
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
  @UseLayer(adapter, implementation)
  @UseDocumentsApi({ path: "/openapi.json", adapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/openapi.json")))).toBe(true);
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/openapi.json")))).toBe(true);
      const response = yield* send(app, "/openapi.json");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
        ok: true,
      });
      yield* send(app, "/openapi.json");
      expect(calls).toBe(3);
    }),
  );
});

it("runs registered HTTP error handlers when document generation fails", async () => {
  const failure = new Error("generation failed");
  const adapter = createToken<ApiAdapter>("test/recover-document");
  const recover = vi.fn((context: EventErrorContext) => {
    expect(context.input).toBe(failure);
    return HttpServerResponse.text("documentation unavailable", { status: 503 });
  });
  class Recover {
    handle(context: EventErrorContext) {
      return recover(context);
    }
  }
  @Module()
  @UseLayer(adapter, {
    generate() {
      throw failure;
    },
  })
  @UseDocumentsApi({ path: "/docs", adapter, errorHandlers: [Recover] })
  class Root {}

  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/docs");
      expect(response.status).toBe(503);
      expect(recover).toHaveBeenCalledOnce();
    }),
  );
});

it("uses resolved application registrations rather than a fresh static inspection", async () => {
  const Prefix = createToken<string>("test/openapi-prefix");
  @Get("/dynamic")
  class Dynamic {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }
  @Module()
  @UseLayer(Prefix, "/resolved")
  @UseHttp({ handlers: [Dynamic] }, function* () {
    return { server: { url: yield* serviceKey(Prefix) } };
  })
  class DynamicModule {}
  @Module()
  @UseModule(DynamicModule)
  @UseOpenApi("/openapi.json")
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/openapi.json");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(document.paths).toHaveProperty("/resolved/dynamic");
    }),
  );
});

it("serves bases unchanged when there are no declarations, and fails without a base", async () => {
  const base = { asyncapi: "3.0.0", info: { title: "Events", version: "0.1" } };
  @Module()
  @UseOpenApi("/missing")
  @UseAsyncApi("/empty", base)
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/missing")))).toBe(true);
      const response = yield* send(app, "/empty");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual(base);
    }),
  );
});

it("applies endpoint middleware before generating or serving cached documents", async () => {
  const denied = new Error("forbidden");
  const generate = vi.fn(() => ({ ok: true }));
  const adapter = createToken<ApiAdapter>("test/guarded");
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
  @UseLayer(adapter, { generate })
  @UseDocumentsApi({ path: "/openapi.json", adapter, middleware: [Guard] })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const forbidden = yield* Effect.exit(send(app, "/openapi.json"));
      expect(Exit.isFailure(forbidden) && Cause.squash(forbidden.cause)).toBe(denied);
      expect(generate).not.toHaveBeenCalled();
      const allowed = yield* send(app, "/openapi.json", { "x-allowed": "yes" });
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(allowed).json())).toEqual({
        ok: true,
      });
      const cachedForbidden = yield* Effect.exit(send(app, "/openapi.json"));
      expect(Exit.isFailure(cachedForbidden) && Cause.squash(cachedForbidden.cause)).toBe(denied);
      expect(generate).toHaveBeenCalledTimes(1);
    }),
  );
});

it("applies middleware already registered on the declaring module", async () => {
  const denied = new Error("forbidden");
  @Middleware()
  class Guard {
    @OnStage(HttpRequestLifecycle, "guard")
    authorize() {
      throw denied;
    }
  }
  @Module()
  @UseHttp({ handlers: [], middleware: [Guard] })
  @UseOpenApi("/openapi.json", {})
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const forbidden = yield* Effect.exit(send(app, "/openapi.json"));
      expect(Exit.isFailure(forbidden) && Cause.squash(forbidden.cause)).toBe(denied);
    }),
  );
});

it("awaits asynchronous adapters, shares in-flight work, and retries rejected work", async () => {
  let calls = 0;
  const adapter = createToken<ApiAdapter>("test/async");
  const implementation: ApiAdapter = {
    async generate() {
      calls++;
      await Promise.resolve();
      if (calls === 1) {
        throw new Error("not ready");
      }
      return { ok: true };
    },
  };
  @Module()
  @UseLayer(adapter, implementation)
  @UseDocumentsApi({ path: "/openapi.json", adapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/openapi.json")))).toBe(true);
      const responses = yield* Effect.all(
        [send(app, "/openapi.json"), send(app, "/openapi.json")],
        {
          concurrency: "unbounded",
        },
      );
      for (const response of responses) {
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
          ok: true,
        });
      }
      yield* send(app, "/openapi.json");
      expect(calls).toBe(2);
    }),
  );
});

it("serves both formats with a prefixed business module and excludes all documentation routes", async () => {
  const openApi = {
    openapi: "3.0.0",
    info: { title: "Base", version: "0.1", description: "Base description" },
    servers: [{ url: "https://api.example.test" }],
    paths: { "/api/users": { get: { summary: "replaced" }, post: { summary: "kept" } } },
  };
  const asyncApi = {
    asyncapi: "3.0.0",
    operations: {
      "UsersModule.messaging:user.created.UserCreated": { action: "send", title: "replaced" },
    },
  };

  @Get("/users")
  @Operation({ summary: "Users", tags: ["generated"] })
  class Users {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }
  @OnMessage("user.created")
  @Payload(Schema.Struct({ name: Schema.String }))
  class UserCreated {
    handle() {}
  }
  const consumer = createToken<MessagingAdapter>("test/messages");
  @Module()
  @UseHttp({ handlers: [Users] }, { server: { url: "/api" } })
  @UseMessaging({
    adapter: {
      token: consumer,
      provider: { token: consumer, use: { consume: () => Effect.succeed(Effect.never) } },
      mount: () => () => {},
    },
    handlers: [UserCreated],
  })
  class UsersModule {}

  @Module()
  @UseModule(UsersModule)
  @UseOpenApi("/docs/", openApi)
  @UseAsyncApi("/events/", asyncApi)
  @UseOpenApi("/docs-alternate/", { info: { description: "Alternate" } })
  class Root {}

  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const business = yield* send(app, "/api/users");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(business).text())).toBe("ok");
      const open = yield* send(app, "/docs/");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(open).json());
      expect(document).toMatchObject({
        openapi: "3.1.0",
        info: { title: "Root", version: "1.0.0", description: "Base description" },
        servers: openApi.servers,
        paths: {
          "/api/users": {
            get: { summary: "Users", tags: ["generated"] },
            post: { summary: "kept" },
          },
        },
      });
      expect(Object.keys(document.paths)).toEqual(["/api/users"]);
      const alternate = yield* send(app, "/docs-alternate/");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(alternate).json())).toMatchObject(
        {
          info: { description: "Alternate" },
        },
      );
      const events = yield* send(app, "/events/");
      const eventsDocument = yield* Effect.promise(() => HttpServerResponse.toWeb(events).json());
      expect(eventsDocument).toMatchObject({
        channels: {
          "UsersModule.messaging:user.created": {
            address: "messaging:user.created",
            messages: {
              "messaging:user.created": { payload: { properties: { name: { type: "string" } } } },
            },
          },
        },
        operations: {
          "UsersModule.messaging:user.created.UserCreated": { action: "receive" },
        },
      });
      expect(
        eventsDocument.operations["UsersModule.messaging:user.created.UserCreated"],
      ).not.toHaveProperty("title");
      for (const path of ["/api/docs/", "/api/events/"]) {
        expect(Exit.isFailure(yield* Effect.exit(send(app, path)))).toBe(true);
      }
    }),
  );
  expect(openApi.paths["/api/users"].get).toEqual({ summary: "replaced" });
  expect(asyncApi.operations["UsersModule.messaging:user.created.UserCreated"].action).toBe("send");
});

it("includes consumers configured through the messaging module", async () => {
  const adapter = createToken<MessagingAdapter>("test/manual-messaging");
  @OnMessage("manual")
  class Manual {
    handle() {}
  }
  @Module()
  @UseModule(EventModule.configure({ handlers: [Manual], lifecycle: MessageLifecycle }))
  @UseModule(MessagingModule.configure({ handlers: [Manual], adapter }))
  @UseLayer(adapter, {
    consume: () => Effect.succeed(Effect.never),
  })
  class Feature {}
  @Module()
  @UseModule(Feature)
  @UseAsyncApi("/events")
  class Root {}

  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/events");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toMatchObject({
        channels: { "Feature.messaging:manual": { address: "messaging:manual" } },
        operations: { "Feature.messaging:manual.Manual": { action: "receive" } },
      });
    }),
  );
});

it("rejects invalid and duplicate paths, missing adapters, and non-root registrations", async () => {
  expect(() => UseOpenApi("docs")).toThrow("literal absolute path");
  expect(() => UseOpenApi("/docs?query=1")).toThrow("literal absolute path");
  @Module()
  @UseOpenApi("/docs")
  @UseAsyncApi("/docs")
  class Duplicate {}
  await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
    "Multiple HTTP handlers for GET /docs",
  );

  @Module()
  @UseOpenApi("/docs")
  class Feature {}
  @Module()
  @UseModule(Feature)
  class Root {}
  await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
    "ApiDocumentModule is root-only",
  );

  const adapter = createToken<ApiAdapter>("test/missing-adapter");
  @Module()
  @UseDocumentsApi({ path: "/docs", adapter })
  class MissingAdapter {}
  await expect(Effect.runPromise(createApplication(MissingAdapter))).rejects.toThrow(
    "test/missing-adapter",
  );
});
