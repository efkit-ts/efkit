import type { ModuleClass } from "@efkit/core/contracts";
import type { AppMiddlewareEntry } from "@efkit/events";
import { it as effectTest } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { Middleware, OnStage, UseMiddleware } from "@efkit/events";
import { Cause, Deferred, Effect, Exit, Fiber, Scope, Stream } from "effect";
import {
  HttpServer,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { TestClock } from "effect/testing";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  Get,
  Post,
  Sse,
  UseHttp,
  HttpCsrfMiddleware,
  HttpMiddlewareId,
  HttpRequestLifecycle,
} from "../src/index.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(
  root: ModuleClass,
  test: (app: HttpApp) => Effect.Effect<void, unknown>,
  middleware: readonly AppMiddlewareEntry[] = [],
) {
  return Effect.scoped(
    Effect.gen(function* () {
      const served = yield* Deferred.make<HttpApp, unknown>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
      });
      const application = createApplication(root, { events: { middleware } }).pipe(
        Effect.provideService(HttpServer.HttpServer, server),
        Effect.onExit((exit) =>
          exit._tag === "Failure" ? Deferred.failCause(served, exit.cause) : Effect.void,
        ),
      );
      yield* application.pipe(Effect.forkScoped);
      yield* test(yield* Deferred.await(served));
    }),
  );
}

function dispatch(app: HttpApp, path: string, init: RequestInit = {}) {
  return app.pipe(
    Effect.provideService(
      HttpServerRequest.HttpServerRequest,
      HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, init)),
    ),
  );
}

function send(app: HttpApp, path: string, init: RequestInit = {}) {
  return Effect.scoped(
    dispatch(app, path, init).pipe(
      Effect.catch((e) =>
        HttpServerRespondable.isRespondable(e)
          ? HttpServerRespondable.toResponse(e)
          : Effect.fail(e),
      ),
    ),
  );
}

describe("HTTP CSRF", () => {
  it("issues a signed cookie and rejects a missing or invalid token before POST handling", async () => {
    let submitted = 0;
    @Get("/form")
    class Form {
      handle() {
        return HttpServerResponse.text("ok");
      }
    }
    @Post("/submit")
    class Submit {
      handle() {
        submitted++;
        return HttpServerResponse.text("submitted");
      }
    }
    const guard = {
      middleware: HttpCsrfMiddleware,
      parameters: {
        cookieName: "__Host-form",
        headerName: "X-Form-Token",
        secret: "test-signing-key",
      },
      id: HttpMiddlewareId.csrf,
    };
    @Module()
    @UseHttp({ handlers: [Form, Submit] })
    class Root {}

    await Effect.runPromise(
      withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const get = HttpServerResponse.toWeb(yield* send(app, "/form"));
            expect(get.status).toBe(200);
            expect(yield* Effect.promise(() => get.text())).toBe("ok");
            const issued = get.headers.get("set-cookie")!;
            expect(issued).toMatch(/^__Host-form=[0-9a-f]{64}\.[0-9a-f]{64};/);
            expect(issued).toContain("Secure");
            expect(get.headers.get("cache-control")).toBe("no-store");
            const [cookie] = issued.split(";");
            const token = cookie!.slice("__Host-form=".length).split(".")[0]!;

            for (const headers of [
              new Headers(),
              new Headers({ cookie: cookie! }),
              new Headers({ cookie: cookie!, "x-form-token": "0".repeat(64) }),
              new Headers({ cookie: `${cookie}.extra`, "x-form-token": token }),
              new Headers({
                cookie: `__Host-form=${token}.${"0".repeat(64)}`,
                "x-form-token": token,
              }),
            ]) {
              const response = yield* send(app, "/submit", { method: "POST", headers });
              expect(response.status).toBe(403);
            }
            expect(submitted).toBe(0);
            const forbidden = yield* Effect.flip(
              Effect.scoped(dispatch(app, "/submit", { method: "POST" })),
            );
            expect(forbidden).toMatchObject({ _tag: "CsrfForbiddenError", message: "Forbidden" });
            expect((forbidden as Error).name).toBe("CsrfForbiddenError");
            expect(HttpServerRespondable.isRespondable(forbidden)).toBe(true);
            const accepted = yield* send(app, "/submit", {
              method: "POST",
              headers: { cookie: cookie!, "x-form-token": token },
            });
            expect(accepted.status).toBe(200);
            expect(submitted).toBe(1);
            expect(HttpServerResponse.toWeb(accepted).headers.has("set-cookie")).toBe(false);

            const reused = yield* send(app, "/form", {
              method: "HEAD",
              headers: { cookie: cookie! },
            });
            expect(reused.status).toBe(200);
            expect(HttpServerResponse.toWeb(reused).headers.has("set-cookie")).toBe(false);
            const rotated = yield* send(app, "/form", { headers: { cookie: `${cookie}.invalid` } });
            expect(HttpServerResponse.toWeb(rotated).headers.get("set-cookie")).toMatch(
              /^__Host-form=[0-9a-f]{64}\.[0-9a-f]{64};/,
            );
          }),
        [guard],
      ),
    );
  });

  it("accepts a cookie signed by createHmac so issued cookies survive a runtime swap", async () => {
    let submitted = 0;
    @Get("/form")
    class Form {
      handle() {
        return HttpServerResponse.text("ok");
      }
    }
    @Post("/submit")
    class Submit {
      handle() {
        submitted++;
        return HttpServerResponse.text("submitted");
      }
    }
    const guard = {
      middleware: HttpCsrfMiddleware,
      parameters: { cookieName: "__Host-form", headerName: "X-Form-Token", secret: "legacy-key" },
      id: HttpMiddlewareId.csrf,
    };
    @Module()
    @UseHttp({ handlers: [Form, Submit] })
    class Root {}

    // The same bytes Node's createHmac("sha256", secret).update(token).digest("hex") produced.
    const token = "ab".repeat(32);
    const signature = createHmac("sha256", "legacy-key").update(token).digest("hex");
    const cookie = `__Host-form=${token}.${signature}`;

    await Effect.runPromise(
      withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const reused = yield* send(app, "/form", { headers: { cookie } });
            expect(HttpServerResponse.toWeb(reused).headers.has("set-cookie")).toBe(false);
            const accepted = yield* send(app, "/submit", {
              method: "POST",
              headers: { cookie, "x-form-token": token },
            });
            expect(accepted.status).toBe(200);
            expect(submitted).toBe(1);
            const forged = createHmac("sha256", "other-key").update(token).digest("hex");
            const rejected = yield* send(app, "/submit", {
              method: "POST",
              headers: { cookie: `__Host-form=${token}.${forged}`, "x-form-token": token },
            });
            expect(rejected.status).toBe(403);
          }),
        [guard],
      ),
    );
  });

  it("lets an app replace the guard without changing the route", async () => {
    @Middleware()
    class Replacement {
      @OnStage(HttpRequestLifecycle, "guard")
      verify() {}
    }
    @UseMiddleware(Replacement, undefined, { id: HttpMiddlewareId.csrf, replace: true })
    @Post("/submit")
    class Submit {
      handle() {
        return HttpServerResponse.text("submitted");
      }
    }
    @Module()
    @UseHttp({ handlers: [Submit] })
    class Root {}

    await Effect.runPromise(
      withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const response = HttpServerResponse.toWeb(
              yield* send(app, "/submit", { method: "POST" }),
            );
            expect(response.status).toBe(200);
            expect(yield* Effect.promise(() => response.text())).toBe("submitted");
          }),
        [{ middleware: HttpCsrfMiddleware, id: HttpMiddlewareId.csrf }],
      ),
    );
  });
});

describe("HTTP SSE", () => {
  effectTest.effect(
    "encodes async generator events and emits them at the configured interval",
    () => {
      @Sse("/events", { interval: 1000 })
      class Events {
        async *handle() {
          yield { data: "first\r\nsecond", event: "update", id: "42" };
          yield { data: { ready: true } };
        }
      }
      @Module()
      @UseHttp({ handlers: [Events] })
      class Root {}

      return withHttp(Root, (app) =>
        Effect.gen(function* () {
          const res = yield* send(app, "/events");
          expect(res.status).toBe(200);
          expect(res.headers["content-type"]).toBe("text/event-stream");
          if (res.body._tag !== "Stream") {
            throw new Error("Expected an SSE stream");
          }
          const chunks: string[] = [];
          const decoded = new TextDecoder();
          const reading = yield* res.body.stream.pipe(
            Stream.runForEach((bytes) =>
              Effect.sync(() => {
                chunks.push(decoded.decode(bytes));
              }),
            ),
            Effect.forkChild,
          );
          yield* TestClock.adjust("999 millis");
          expect(chunks).toEqual([]);
          yield* TestClock.adjust("1 millis");
          expect(chunks).toEqual(["id: 42\nevent: update\ndata: first\ndata: second\n\n"]);
          yield* TestClock.adjust("999 millis");
          expect(chunks).toHaveLength(1);
          yield* TestClock.adjust("1 millis");
          yield* Fiber.join(reading);
          expect(chunks.slice(1)).toEqual(['event: message\ndata: {"ready":true}\n\n']);
        }),
      );
    },
  );

  effectTest.effect("keeps the legacy message line and splits multi-line data", () => {
    @Sse("/events")
    class Events {
      async *handle() {
        yield { data: "hello", id: "7" };
        yield { data: "hello", id: "" };
        yield { data: "" };
        yield "a\nb\rc\r\nd";
        yield { data: { ready: true }, event: "update" };
        yield { data: "text", event: "update", id: "42" };
      }
    }
    @Module()
    @UseHttp({ handlers: [Events] })
    class Root {}

    return withHttp(Root, (app) =>
      Effect.gen(function* () {
        const chunks: string[] = [];
        yield* (yield* sseBody(app, "/events")).pipe(decodeInto(chunks));
        expect(chunks).toEqual([
          "id: 7\nevent: message\ndata: hello\n\n",
          "id: \nevent: message\ndata: hello\n\n",
          "event: message\ndata: \n\n",
          "event: message\ndata: a\ndata: b\ndata: c\ndata: d\n\n",
          'event: update\ndata: {"ready":true}\n\n',
          "id: 42\nevent: update\ndata: text\n\n",
        ]);
      }),
    );
  });

  effectTest.effect("rejects multi-line event names and ids and NUL in ids", () => {
    @Sse("/event")
    class EventName {
      async *handle() {
        yield { data: "safe", event: "update\ninjected" };
      }
    }
    @Sse("/id")
    class Id {
      async *handle() {
        yield { data: "safe", id: "1\ninjected" };
      }
    }
    @Sse("/nul")
    class Nul {
      async *handle() {
        yield { data: "safe", id: "1\0injected" };
      }
    }
    @Module()
    @UseHttp({ handlers: [EventName, Id, Nul] })
    class Root {}

    return withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const path of ["/event", "/id", "/nul"]) {
          const chunks: string[] = [];
          const body = yield* sseBody(app, path);
          const exit = yield* Effect.exit(body.pipe(decodeInto(chunks)));
          expect(Exit.isFailure(exit)).toBe(true);
          if (Exit.isSuccess(exit)) {
            throw new Error("Expected the SSE stream to fail");
          }
          const error = Cause.squash(exit.cause);
          expect(error).toBeInstanceOf(TypeError);
          expect(error).toHaveProperty(
            "message",
            "SSE event and id must fit on one line and id must not contain NUL",
          );
          expect(chunks).toEqual([]);
        }
      }),
    );
  });

  effectTest.effect("closes the source iterator when response consumption is interrupted", () => {
    const pulling = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<IteratorResult<string>>();
    let pulls = 0;
    let returned = false;
    @Sse("/events")
    class Events {
      handle(): AsyncIterable<string> {
        return {
          [Symbol.asyncIterator]() {
            return {
              next: () => {
                if (++pulls === 1) {
                  return Promise.resolve<IteratorResult<string>>({ done: false, value: "first" });
                }
                pulling.resolve();
                return pending.promise;
              },
              return: () => {
                returned = true;
                pending.resolve({ done: true, value: undefined });
                return Promise.resolve<IteratorResult<string>>({ done: true, value: undefined });
              },
            };
          },
        };
      }
    }
    @Module()
    @UseHttp({ handlers: [Events] })
    class Root {}

    return withHttp(Root, (app) =>
      Effect.gen(function* () {
        const chunks: string[] = [];
        const body = yield* sseBody(app, "/events");
        const reading = yield* body.pipe(decodeInto(chunks), Effect.forkChild);
        yield* Effect.promise(() => pulling.promise);
        expect(chunks).toEqual(["event: message\ndata: first\n\n"]);
        expect(returned).toBe(false);
        yield* Fiber.interrupt(reading);
        expect(returned).toBe(true);
        expect(pulls).toBe(2);
      }),
    );
  });
});

function sseBody(app: HttpApp, path: string) {
  return Effect.gen(function* () {
    const res = yield* send(app, path);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/event-stream");
    expect(res.headers["cache-control"]).toBe("no-cache");
    if (res.body._tag !== "Stream") {
      throw new Error("Expected an SSE stream");
    }
    return res.body.stream;
  });
}

function decodeInto(chunks: string[]) {
  const decoder = new TextDecoder();
  return Stream.runForEach((bytes: Uint8Array) =>
    Effect.sync(() => {
      chunks.push(decoder.decode(bytes));
    }),
  );
}
