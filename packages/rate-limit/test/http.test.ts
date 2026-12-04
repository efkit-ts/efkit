import type { ModuleClass } from "@efkit/core/contracts";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseLayer } from "@efkit/core";
import { OnError } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import {
  ByteSize,
  Deferred,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Option,
  Path,
  PlatformError,
  References,
  Stream,
} from "effect";
import {
  Etag,
  HttpEffect,
  HttpPlatform,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { RateLimiter } from "effect/persistence";
import { describe, expect, it } from "vitest";
import { RateLimit, UseRateLimiter } from "../src/index.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(
  root: ModuleClass,
  test: (app: HttpApp) => Effect.Effect<void, unknown, Scope.Scope>,
  services = Layer.empty,
) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const served = yield* Deferred.make<HttpApp, unknown>();
        const server = HttpServer.make({
          address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
          serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
        });
        yield* createApplication(root).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
          Effect.provide(services),
          Effect.onExit((exit) =>
            Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
          ),
          Effect.forkScoped,
        );
        yield* test(yield* Deferred.await(served));
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

function send(app: HttpApp, path: string, headers: Record<string, string> = {}) {
  const request = HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, { headers }));
  return Effect.scoped(
    Effect.gen(function* () {
      const response = yield* Deferred.make<HttpServerResponse.HttpServerResponse>();
      yield* HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.exit,
      );
      return yield* Deferred.await(response);
    }),
  );
}

describe("HTTP rate limiting", () => {
  it("charges routed handlers once, but not misses, manual routes or static files", async () => {
    let keys = 0;
    let calls = 0;
    @Get("/api")
    @RateLimit({
      lifecycle: HttpRequestLifecycle,
      namespace: "http",
      limit: 1,
      windowMs: 60_000,
      key: () => {
        keys++;
        return "client";
      },
    })
    class Api {
      handle() {
        calls++;
        return HttpServerResponse.text("api");
      }
    }
    class ManualRoutes {
      register(router: HttpRouter.HttpRouter) {
        return router.add("GET", "/manual", HttpServerResponse.text("manual"));
      }
    }
    const none = Option.none();
    const info: FileSystem.File.Info = {
      type: "File",
      mtime: none,
      atime: none,
      birthtime: none,
      dev: 0n,
      ino: none,
      mode: 0,
      nlink: none,
      uid: none,
      gid: none,
      rdev: none,
      size: ByteSize.bytes(5),
      blksize: none,
      blocks: none,
    };
    const filesystem = FileSystem.layerNoop({
      stat: (path) =>
        path === "/public/file.txt"
          ? Effect.succeed(info)
          : Effect.fail(
              PlatformError.systemError({ _tag: "NotFound", module: "test", method: "stat" }),
            ),
      stream: () => Stream.make(new TextEncoder().encode("hello")),
    });
    const platform = HttpPlatform.layer.pipe(Layer.provide([filesystem, Etag.layerWeak]));
    @Module()
    @UseRateLimiter()
    @UseLayer(ManualRoutes)
    @UseHttp({
      handlers: [Api],
      routes: ManualRoutes,
      static: { root: "/public", prefix: "/assets" },
    })
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          expect((yield* send(app, "/missing")).status).toBe(404);
          expect((yield* send(app, "/manual")).status).toBe(200);
          expect((yield* send(app, "/assets/file.txt")).status).toBe(200);
          expect(keys).toBe(0);
          expect((yield* send(app, "/api")).status).toBe(200);
          expect(keys).toBe(1);
          expect((yield* send(app, "/api")).status).toBe(500);
          expect(keys).toBe(2);
          expect(calls).toBe(1);
        }),
      Layer.mergeAll(filesystem, Path.layer, platform),
    );
  });

  it("allows an app error handler to return 429 with CORS on the handled error", async () => {
    let calls = 0;
    @OnError(RateLimiter.RateLimiterError)
    class TooMany {
      handle() {
        return HttpServerResponse.text("limited", {
          status: 429,
          headers: { "retry-after": "60" },
        });
      }
    }
    @Get("/api")
    @RateLimit({
      lifecycle: HttpRequestLifecycle,
      namespace: "handled",
      limit: 1,
      windowMs: 60_000,
      key: () => "client",
    })
    class Api {
      handle() {
        calls++;
        return HttpServerResponse.text("ok");
      }
    }
    @Module()
    @UseRateLimiter()
    @UseHttp({
      handlers: [Api],
      errorHandlers: [TooMany],
      cors: { allowedOrigins: ["https://example.com"] },
    })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const headers = { origin: "https://example.com" };
        const ok = yield* send(app, "/api", headers);
        expect(ok.status).toBe(200);
        expect(ok.headers["access-control-allow-origin"]).toBe("https://example.com");
        const limited = yield* send(app, "/api", headers);
        expect(limited.status).toBe(429);
        expect(limited.headers["retry-after"]).toBe("60");
        expect(limited.headers["access-control-allow-origin"]).toBe("https://example.com");
        expect(calls).toBe(1);
      }),
    );
  });
});
