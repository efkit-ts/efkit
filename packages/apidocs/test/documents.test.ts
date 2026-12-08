import type { ModuleClass } from "@efkit/core/contracts";
import type { EventErrorContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { MessagingAdapter } from "@efkit/messaging";
import type { Scope } from "effect";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { JsonMessageCodec } from "@efkit/client";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Middleware, OnError, OnStage } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Operation } from "@efkit/schema";
import { UseSchemaCli } from "@efkit/schema-cli";
import { Response } from "@efkit/schema/http";
import { Payload } from "@efkit/schema/messaging";
import { Cause, Deferred, Effect, Exit, Fiber, References, Schema } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { UseAsyncApi } from "../src/asyncapi.js";
import { UseDocumentsApi, type ApiAdapter } from "../src/index.js";
import { UseOpenApi } from "../src/openapi.js";

function adapterToken(adapter: ApiAdapter) {
  const token = createToken<ApiAdapter>("custom-docs");
  return { token, layer: UseLayer(token, adapter) };
}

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

it("serves the same owner-selected documents as the CLI", async () => {
  @Get("/users/:id")
  @Response(200, Schema.Struct({ name: Schema.String }))
  class Find {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }
  @OnMessage("created")
  @Operation({ summary: "A user was created" })
  @Payload(Schema.Struct({ name: Schema.String }))
  class Created {
    handle() {}
  }
  function transport(channel: string) {
    const Transport = createToken<MessagingAdapter>(channel);
    return {
      token: Transport,
      channels: [channel],
      codec: JsonMessageCodec,
      provider: {
        token: Transport,
        use: {
          client: undefined,
          publish: () => Effect.void,
          consume: () => Effect.succeed(Effect.never),
        },
      },
    };
  }
  @Module()
  @UseHttp({ handlers: [Find] }, { server: { url: "/api" } })
  @UseMessaging({ adapter: transport("users"), handlers: [Created] })
  @UseOpenApi("/docs/")
  @UseAsyncApi("/events/")
  class UsersModule {}
  @Get("/other")
  class OtherRoute extends Find {}
  @OnMessage("other")
  class OtherEvent extends Created {}
  @Module()
  @UseHttp({ handlers: [OtherRoute] })
  @UseMessaging({ adapter: transport("other"), handlers: [OtherEvent] })
  class Other {}
  @Module()
  @UseModule(UsersModule)
  @UseModule(Other)
  class Root {}
  const out = await mkdtemp(join(tmpdir(), "efkit-openapi-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  @Module()
  @UseSchemaCli({ root: Root, out })
  class Cli {}
  try {
    const types = [
      { type: "openapi", endpoint: "/docs/", file: "http.openapi" },
      { type: "asyncapi", endpoint: "/events/", file: "asyncapi" },
    ];
    for (const { type } of types) {
      await Effect.runPromise(
        createApplication(Cli).pipe(
          Effect.provideService(CliInvocation, {
            name: "test",
            version: "1",
            args: ["schema:generate", `--type=${type}`, "--module=users"],
          }),
          Effect.provide(NodeServices.layer),
        ),
      );
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const { type, endpoint, file } of types) {
          const expected = yield* Effect.promise(() =>
            readFile(join(out, `users/${file}.json`), "utf8"),
          );
          const response = yield* send(app, endpoint);
          expect(response.status).toBe(200);
          expect(response.headers["content-type"]).toContain("application/json");
          const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
          expect(document).toEqual(JSON.parse(expected));
          if (type === "openapi") {
            expect(Object.keys(document.paths)).toEqual(["/api/users/{id}"]);
          } else {
            expect(Object.keys(document.channels)).toEqual(["UsersModule.users"]);
            expect(document.operations["UsersModule.users.Created"].summary).toBe(
              "A user was created",
            );
          }
        }
        expect((yield* send(app, "/api/users/123")).status).toBe(200);
        for (const path of ["/docs", "/DOCS/", "/api/docs/", "/events", "/api/events/"]) {
          expect(Exit.isFailure(yield* Effect.exit(send(app, path)))).toBe(true);
        }
      }),
    );
  } finally {
    log.mockRestore();
    await rm(out, { recursive: true, force: true });
  }
});

it("resolves scoped adapters and caches independently by registration and application", async () => {
  const left = { name: "left" };
  const right = { name: "right" };
  const first = vi.fn<ApiAdapter["generate"]>(({ owner }, base) => ({ owner: owner.name, base }));
  const second = vi.fn<ApiAdapter["generate"]>(({ owner }) => ({ second: owner.name }));
  const { token, layer } = adapterToken({ generate: first });
  const other = adapterToken({ generate: second });
  @Module()
  @layer
  @UseDocumentsApi({ path: "/left/", adapter: token, baseSpecs: left })
  @UseDocumentsApi({ path: "/right/", adapter: token, baseSpecs: right })
  class First {}
  @Module()
  @other.layer
  @UseDocumentsApi({ path: "/second/", adapter: other.token })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  class Root {}

  const request = (app: HttpApp) =>
    Effect.gen(function* () {
      for (const [path, expected] of [
        ["/left/", { owner: "First", base: left }],
        ["/right/", { owner: "First", base: right }],
        ["/left/?reload=1", { owner: "First", base: left }],
        ["/second/", { second: "Second" }],
      ] as const) {
        const response = yield* send(app, path);
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual(
          expected,
        );
      }
    });
  await withHttp(Root, request);
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(1);
  expect(first.mock.calls[0]![0]).toMatchObject({ owner: First, graph: { root: Root } });
  expect(first.mock.calls[0]![1]).toBe(left);
  expect(first.mock.calls[1]![1]).toBe(right);
  await withHttp(Root, request);
  expect(first).toHaveBeenCalledTimes(4);
  expect(second).toHaveBeenCalledTimes(2);
  expect(first.mock.calls[0]![0].graph).not.toBe(first.mock.calls[2]![0].graph);
});

it("retries generation and serialization failures instead of caching them", async () => {
  let calls = 0;
  class GenerationFailure extends Error {}
  const failure = new GenerationFailure("generation failed");
  const { token, layer } = adapterToken({
    generate() {
      calls++;
      if (calls === 1) {
        throw failure;
      }
      if (calls === 2) {
        return { invalid: 1n };
      }
      return { ok: true };
    },
  });
  const reported: unknown[] = [];
  @OnError(GenerationFailure)
  class LocalReport {
    handle(context: EventErrorContext) {
      expect(context.metadata.module).toBe(Feature);
      reported.push(["local", context.input]);
    }
  }
  class GlobalReport {
    handle(context: EventErrorContext) {
      reported.push(["root", context.input]);
    }
  }
  @Module()
  @layer
  @UseDocumentsApi({ path: "/docs/", adapter: token, errorHandlers: [LocalReport] })
  class Feature {}
  @Module()
  @UseHttp({ handlers: [], errorHandlers: [GlobalReport] })
  @UseModule(Feature)
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const failed = yield* Effect.exit(send(app, "/docs/"));
      expect(Exit.isFailure(failed) && Cause.squash(failed.cause)).toBe(failure);
      expect(reported).toEqual([["local", failure]]);
      const invalid = yield* Effect.exit(send(app, "/docs/"));
      expect(Exit.isFailure(invalid) && Cause.squash(invalid.cause)).toBeInstanceOf(TypeError);
      expect(reported[1]).toEqual(["root", Exit.isFailure(invalid) && Cause.squash(invalid.cause)]);
      expect(reported).toHaveLength(2);
      const response = yield* send(app, "/docs/");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
        ok: true,
      });
      yield* send(app, "/docs/");
      expect(calls).toBe(3);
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
  @UseOpenApi("/docs/")
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/docs/");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(document.paths).toHaveProperty("/resolved/dynamic");
    }),
  );
});

it("serves a base without declarations and otherwise fails explicitly", async () => {
  const open = { openapi: "3.1.0", info: { title: "HTTP", version: "0.1.0" }, paths: {} };
  const events = {
    asyncapi: "3.0.0",
    info: { title: "Events", version: "0.1.0" },
    channels: {},
    operations: {},
  };
  @Module()
  @UseOpenApi("/open/", open)
  @UseOpenApi("/caf%C3%A9/", open)
  @UseAsyncApi("/events/", events)
  @UseOpenApi("/empty-open")
  @UseAsyncApi("/empty-events")
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      for (const [path, expected] of [
        ["/open/", open],
        ["/café/", open],
        ["/events/", events],
      ] as const) {
        const response = yield* send(app, path);
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual(
          expected,
        );
      }
      for (const [path, type] of [
        ["/empty-open", "openapi"],
        ["/empty-events", "asyncapi"],
      ] as const) {
        const exit = yield* Effect.exit(send(app, path));
        expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toEqual(
          new Error(`Root declares nothing that can produce ${type}`),
        );
      }
    }),
  );
});

it("applies endpoint middleware before generating or serving cached documents", async () => {
  const denied = new Error("forbidden");
  const generate = vi.fn(() => ({ ok: true }));
  const { token, layer } = adapterToken({ generate });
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
  @layer
  @UseDocumentsApi({ path: "/openapi.json", adapter: token, middleware: [Guard] })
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
  const { token, layer } = adapterToken({
    async generate() {
      calls++;
      await Promise.resolve();
      if (calls === 1) {
        throw new Error("not ready");
      }
      return { ok: true };
    },
  });
  @Module()
  @layer
  @UseDocumentsApi({ path: "/openapi.json", adapter: token })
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

it("rejects invalid paths, missing adapters, and duplicate paths", async () => {
  const adapter = createToken<ApiAdapter>("missing-docs-adapter");
  for (const path of [
    "",
    "relative",
    "//host",
    "/docs?query",
    "/docs#fragment",
    "/:param",
    "/docs/*",
  ]) {
    expect(() => UseDocumentsApi({ path, adapter })).toThrow("exact absolute HTTP path");
  }
  @Module()
  @UseDocumentsApi({ path: "/missing/", adapter })
  class Missing {}
  await expect(
    withHttp(Missing, (app) => send(app, "/missing/").pipe(Effect.asVoid)),
  ).rejects.toThrow(/missing-docs-adapter/);

  @Get("/docs/")
  class Route {
    handle() {
      return HttpServerResponse.empty();
    }
  }
  @Module()
  @UseHttp({ handlers: [Route] })
  @UseOpenApi("/docs/")
  class Duplicate {}
  await expect(withHttp(Duplicate, () => Effect.void)).rejects.toThrow(
    "Multiple HTTP handlers for GET /docs/",
  );
});
