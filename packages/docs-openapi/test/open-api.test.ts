import type { ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { DocumentAdapter } from "@efkit/schema";
import type { Scope } from "effect";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { createToken, Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { Middleware, OnStage } from "@efkit/events";
import { Get, HttpModule, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { UseSchemaCli } from "@efkit/schema-cli";
import { httpOpenApiAdapter, openApiAdapter } from "@efkit/schema-cli/openapi";
import { UseApiDocument } from "@efkit/schema/extension";
import { Response } from "@efkit/schema/http";
import { Cause, Deferred, Effect, Exit, Fiber, References, Schema } from "effect";
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { UseOpenApi } from "../src/index.js";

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

it("serves the wired OpenAPI shorthand independently of the declaring module's HTTP prefix", async () => {
  @Get("/users")
  class Users {
    handle() {
      return HttpServerResponse.text("ok");
    }
  }
  @Module()
  @UseHttp({ handlers: [Users], server: { url: "/api/v1" } })
  @UseOpenApi("/docs")
  class Root {}
  expect(openApiAdapter).toBe(httpOpenApiAdapter);
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/docs");
      expect(response.status).toBe(200);
      expect(response.headers["content-type"]).toContain("application/json");
      const body = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(body.paths).toHaveProperty("/api/v1/users");
      expect(body.paths).toHaveProperty("/docs");
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/api/v1/docs")))).toBe(true);
    }),
  );
});

it("registers a document module alongside shared HTTP and owns its HTTP route", async () => {
  const generate = vi.fn((..._args: Parameters<DocumentAdapter["generate"]>) => ({ ok: true }));
  @Module()
  @UseHttp({ handlers: [], server: { url: "/api/v1" } })
  @UseApiDocument({ adapter: { generate }, path: "/docs" })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/docs");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
        ok: true,
      });
    }),
  );
  const graph = generate.mock.calls[0]![0];
  const documentModule = graph.modules.find((module) => module.name === "ApiDocumentModule");
  expect(documentModule).toBeDefined();
  expect(graph.uses.some((use) => use.owner === Root && use.module === documentModule)).toBe(true);
  expect(
    graph.uses.some(
      (use) => use.owner === Root && use.module === HttpModule && use.visibility?.shared,
    ),
  ).toBe(true);
  expect(graph.uses.some((use) => use.owner === documentModule && use.module === HttpModule)).toBe(
    true,
  );
});

it("rejects server configuration in both HTTP arguments", async () => {
  @Module()
  @UseHttp({ handlers: [], server: { url: "/first" } }, { server: { url: "/second" } })
  @UseOpenApi("/docs")
  class Root {}
  await expect(withHttp(Root, () => Effect.void)).rejects.toMatchObject({
    message: "Root failed resolving configuration factory for HttpModule",
    cause: expect.objectContaining({ message: "HTTP server must be configured only once" }),
  });
});

it("supports a static HTTP prefix with injected options and the default OpenAPI route", async () => {
  const Setting = createToken<string>("test/http-options");
  let resolved = "";
  @Module()
  @UseLayer(Setting, "ready")
  @UseHttp({ handlers: [], server: { url: "/api" } }, function* () {
    resolved = yield* serviceKey(Setting);
    return {};
  })
  @UseOpenApi()
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/openapi.json");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(document.paths).toHaveProperty("/openapi.json");
      expect(resolved).toBe("ready");
    }),
  );
});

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
  @UseApiDocument({ module: UsersModule, adapter: httpOpenApiAdapter })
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

it("reuses successful documents but isolates applications and selected modules", async () => {
  const generate = vi.fn((...args: Parameters<DocumentAdapter["generate"]>) =>
    httpOpenApiAdapter.generate(...args),
  );
  const adapter: DocumentAdapter = { generate };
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
  @UseApiDocument({ path: "/first.json", module: First, adapter })
  @UseApiDocument({ path: "/second.json", module: Second, adapter })
  class Root {}

  const request = (app: HttpApp) =>
    Effect.gen(function* () {
      const first = yield* send(app, "/first.json");
      const again = yield* send(app, "/first.json");
      const second = yield* send(app, "/second.json");
      const firstBody = yield* Effect.promise(() => HttpServerResponse.toWeb(first).text());
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(again).text())).toBe(firstBody);
      expect(JSON.parse(firstBody).paths).toHaveProperty("/a");
      expect(JSON.parse(firstBody).paths).not.toHaveProperty("/b");
      const secondBody = yield* Effect.promise(() => HttpServerResponse.toWeb(second).json());
      expect(secondBody.paths).toHaveProperty("/b");
      expect(secondBody.paths).not.toHaveProperty("/a");
    });
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(2);
  await withHttp(Root, request);
  expect(generate).toHaveBeenCalledTimes(4);
});

it("retries generation and serialization failures instead of caching them", async () => {
  let calls = 0;
  const adapter: DocumentAdapter = {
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
  @UseApiDocument({ path: "/openapi.json", adapter })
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
  @UseApiDocument({ module: DynamicModule, adapter: httpOpenApiAdapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/openapi.json");
      const document = yield* Effect.promise(() => HttpServerResponse.toWeb(response).json());
      expect(document.paths).toHaveProperty("/resolved/dynamic");
    }),
  );
});

it("rejects unknown modules and modules without HTTP declarations", async () => {
  @Module()
  class Missing {}
  @Module()
  class Empty {}
  @Module()
  @UseModule(Empty)
  @UseApiDocument({ path: "/missing", module: Missing, adapter: httpOpenApiAdapter })
  @UseApiDocument({ path: "/empty", module: Empty, adapter: httpOpenApiAdapter })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/missing")))).toBe(true);
      expect(Exit.isFailure(yield* Effect.exit(send(app, "/empty")))).toBe(true);
    }),
  );
});

it("applies endpoint middleware before generating or serving cached documents", async () => {
  const denied = new Error("forbidden");
  const generate = vi.fn(() => ({ ok: true }));
  const Allowed = createToken<string>("test/document-allowed");
  @Middleware()
  class Guard {
    constructor(private readonly allowed: string) {}

    @OnStage(HttpRequestLifecycle, "guard")
    authorize(context: HttpEventContext) {
      if (context.request.headers["x-allowed"] !== this.allowed) {
        throw denied;
      }
    }
  }
  @Module()
  @UseLayer(Allowed, "yes")
  @UseLayer({
    token: Guard,
    *use() {
      return new Guard(yield* serviceKey(Allowed));
    },
  })
  class DocumentPolicy {}
  @Module()
  @UseModule(DocumentPolicy, { shared: true })
  @UseApiDocument({ path: "/openapi.json", adapter: { generate }, middleware: [Guard] })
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

it("keeps the declaring module's HTTP middleware separate from the document module", async () => {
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
  @UseApiDocument({ path: "/openapi.json", adapter: { generate: () => ({ ok: true }) } })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/openapi.json");
      expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).json())).toEqual({
        ok: true,
      });
    }),
  );
});

it("awaits asynchronous adapters, shares in-flight work, and retries rejected work", async () => {
  let calls = 0;
  const adapter: DocumentAdapter = {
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
  @UseApiDocument({ path: "/openapi.json", adapter })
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
