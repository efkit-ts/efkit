import { createApplication } from "@effex/app";
import { bootstrap } from "@effex/app/host";
import { Module, UseLayer, UseModule } from "@effex/core";
import { defineInjection } from "@effex/core/extension";
import {
  EventBus,
  EventModule,
  Middleware,
  On as OnEvent,
  OnStage,
  UseMiddleware,
} from "@effex/events";
import { Cause, Deferred, Effect, Exit, Fiber, References } from "effect";
import { HttpRouter, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it } from "vitest";
import {
  Delete,
  Get,
  Head,
  HttpModule,
  On,
  Options,
  Patch,
  Post,
  Put,
  Query,
  Trace,
} from "../src/index.js";
import type { ApplicationContext, ModuleClass } from "@effex/core/contracts";
import type { EventHandler } from "@effex/events";
import type { Scope } from "effect";
import type { HttpEventContext } from "../src/index.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(
  root: ModuleClass,
  test: (app: HttpApp) => Effect.Effect<void, unknown, Scope.Scope>,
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

function send(app: HttpApp, path: string, method = "GET", body?: string) {
  const request = new Request(`http://localhost${path}`, {
    method: method === "TRACE" ? "GET" : method,
    ...(body === undefined ? {} : { body }),
  });
  if (method === "TRACE") Object.defineProperty(request, "method", { value: method });
  return Effect.scoped(
    app.pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        HttpServerRequest.fromWeb(request),
      ),
    ),
  );
}

function json(response: HttpServerResponse.HttpServerResponse) {
  return Effect.promise(() => HttpServerResponse.toWeb(response).json());
}

describe("HTTP event handlers", () => {
  it("requires an explicitly visible EventModule instead of importing one implicitly", async () => {
    @Module()
    @UseModule(HttpModule)
    class Missing {}
    await expect(bootstrap(Missing)).rejects.toThrow("requires inaccessible module: EventModule");
    @Module()
    @UseModule(EventModule, {})
    @UseModule(HttpModule)
    class Sibling {}
    await expect(bootstrap(Sibling)).rejects.toThrow("requires inaccessible module: EventModule");
  });

  it("does not decode non-JSON bodies unless a handler asks for decoding", async () => {
    @Post("/text")
    class Text {
      *handle(context: HttpEventContext) {
        return HttpServerResponse.text(yield* context.request.text);
      }
    }
    @Module()
    @UseModule(EventModule, { handlers: [Text] }, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/text", "POST", "not-json");
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
          "not-json",
        );
      }),
    );
  });

  it("uses constructor DI, path/query/body data and existing scoped event middleware", async () => {
    const calls: string[] = [];
    let before: HttpEventContext | undefined;
    class Users {
      get(id: string | undefined) {
        return { id, name: "Ada" };
      }
    }
    @Middleware()
    class Audit {
      @OnStage("guard")
      before(context: HttpEventContext) {
        before = context;
        calls.push("before");
        return Effect.acquireRelease(Effect.void, () =>
          Effect.sync(() => {
            calls.push("release");
          }),
        );
      }
      @OnStage("response")
      after(context: HttpEventContext) {
        expect(context).toBe(before);
        expect(calls).toEqual(["before", "handle"]);
        if (!HttpServerResponse.isHttpServerResponse(context.result))
          throw new TypeError("Expected a response");
        context.result = HttpServerResponse.setHeader(context.result, "x-audit", "done");
        calls.push("after");
      }
    }
    @On({ method: "POST", path: "/user/:id" })
    @UseMiddleware(Audit)
    @defineInjection(() => [Users])
    class GetUserHandler implements EventHandler<HttpEventContext> {
      constructor(private readonly users: Users) {}

      *handle(context: HttpEventContext) {
        expect(context).toBe(before);
        const current = yield* HttpServerRequest.HttpServerRequest;
        expect(current).toBe(context.request);
        expect(context.event).toBe(context.request);
        expect(context.headers).toBe(context.request.headers);
        const body = yield* context.request.json;
        const user = this.users.get(context.params.id);
        calls.push("handle");
        return HttpServerResponse.jsonUnsafe(
          { ...user, body, url: context.request.url, query: context.query },
          { status: 201 },
        );
      }
    }
    @Module()
    @UseLayer(Users)
    @UseModule(EventModule, {
      handlers: [GetUserHandler],
      lifecycle: { before: ["guard"], after: ["response"] },
    })
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseModule(EventModule, {}, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(
          app,
          "/user/42?detail=yes&tag=one&tag=two",
          "POST",
          '{"hello":"world"}',
        );
        expect(response.status).toBe(201);
        expect(response.headers["x-audit"]).toBe("done");
        expect(yield* json(response)).toEqual({
          id: "42",
          name: "Ada",
          body: { hello: "world" },
          url: "/user/42?detail=yes&tag=one&tag=two",
          query: { detail: "yes", tag: ["one", "two"] },
        });
        expect(calls).toEqual(["before", "handle", "after", "release"]);
      }),
    );
  });

  it.each([
    ["GET", Get],
    ["POST", Post],
    ["PUT", Put],
    ["PATCH", Patch],
    ["DELETE", Delete],
    ["HEAD", Head],
    ["OPTIONS", Options],
    ["TRACE", Trace],
    ["QUERY", Query],
  ] as const)("routes @%s shorthand through EventBus", async (method, decorate) => {
    let seen: HttpEventContext | undefined;
    @decorate("/method/:id")
    class Handler implements EventHandler<HttpEventContext> {
      async handle(context: HttpEventContext) {
        seen = context;
        return HttpServerResponse.empty({ status: 202 });
      }
    }
    @Module()
    @UseModule(EventModule, { handlers: [Handler] }, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/method/7", method)).status).toBe(202);
        expect(seen?.request.method).toBe(method);
        expect(seen?.params).toEqual({ id: "7" });
      }),
    );
  });

  it("keeps module middleware local and ordinary events on the same dispatcher", async () => {
    const calls: string[] = [];
    let dispatcher: EventBus | undefined;
    class Ping {}
    @OnEvent(Ping)
    class PingHandler {
      handle() {
        calls.push("ping");
        return "pong";
      }
    }
    @Middleware()
    class Local {
      @OnStage("guard")
      before() {
        calls.push("local");
      }
    }
    @Get("/first")
    class First {
      handle() {
        calls.push("first");
        return HttpServerResponse.empty();
      }
    }
    @Get("/second")
    class Second {
      handle() {
        calls.push("second");
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseMiddleware(Local)
    @UseModule(EventModule, {
      handlers: [First],
      lifecycle: { before: ["guard"], after: [] },
    })
    class FirstFeature {}
    @Module()
    @UseModule(EventModule, { handlers: [Second] })
    class SecondFeature {}
    @Module()
    @UseModule(FirstFeature)
    @UseModule(SecondFeature)
    @UseModule(EventModule, { handlers: [PingHandler] }, { shared: true })
    @UseModule(HttpModule)
    class Root {
      ready(context: ApplicationContext) {
        dispatcher = context.get(EventBus);
      }
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        yield* send(app, "/first");
        yield* send(app, "/second");
        if (!dispatcher) throw new Error("Missing dispatcher");
        expect(yield* dispatcher.dispatchEffect(new Ping())).toBe("pong");
        expect(calls).toEqual(["local", "first", "second", "ping"]);
      }),
    );
  });

  it("preserves GET-to-HEAD fallback, explicit HEAD routes and manual route registration", async () => {
    let gets = 0;
    @Get("/user/:id")
    class User {
      handle() {
        gets++;
        return HttpServerResponse.text("user");
      }
    }
    @Head("/user/:id")
    class UserHead {
      handle() {
        return HttpServerResponse.empty({ status: 204 });
      }
    }
    class ManualRoutes {
      register(router: HttpRouter.HttpRouter) {
        return router.add("GET", "/manual", HttpServerResponse.text("manual"));
      }
    }
    @Module({ visibility: "global" })
    @UseLayer(ManualRoutes)
    class ManualModule {}
    @Module()
    @UseModule(ManualModule)
    @UseModule(EventModule, { handlers: [User, UserHead] }, { shared: true })
    @UseModule(HttpModule, { routes: ManualRoutes })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/user/1", "HEAD")).status).toBe(204);
        expect(gets).toBe(0);
        yield* send(app, "/user/1");
        expect(gets).toBe(1);
        const manual = yield* send(app, "/manual", "HEAD");
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(manual).text())).toBe("manual");
      }),
    );
  });

  it("preserves request failures and reports invalid responses instead of serializing them", async () => {
    const failure = new Error("request failed");
    @Get("/failure")
    class Failure {
      handle() {
        return Effect.fail(failure);
      }
    }
    @Get("/invalid")
    class Invalid {
      handle() {
        return { not: "a response" };
      }
    }
    @Module()
    @UseModule(EventModule, { handlers: [Failure, Invalid] }, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const [path, message] of [
          ["/failure", "request failed"],
          ["/invalid", "must return an HttpServerResponse"],
          ["/missing", "RouteNotFound"],
        ] as const) {
          const exit = yield* Effect.exit(send(app, path));
          expect(Exit.isFailure(exit)).toBe(true);
          if (Exit.isFailure(exit)) {
            const error = Cause.squash(exit.cause);
            if (path === "/failure") expect(error).toBe(failure);
            else expect(String(error)).toContain(message);
          }
        }
      }),
    );
  });

  it("cancels requests in the caller fiber and releases event resources", async () => {
    const entered = Deferred.makeUnsafe<void>();
    let released = false;
    @Get("/pending")
    class Pending {
      handle() {
        return Effect.gen(function* () {
          yield* Effect.acquireRelease(Effect.void, () =>
            Effect.sync(() => {
              released = true;
            }),
          );
          yield* Deferred.succeed(entered, undefined);
          return yield* Effect.never;
        });
      }
    }
    @Module()
    @UseModule(EventModule, { handlers: [Pending] }, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const request = yield* Effect.forkScoped(send(app, "/pending"));
        yield* Deferred.await(entered);
        yield* Fiber.interrupt(request);
        expect(released).toBe(true);
      }),
    );
  });

  it("rejects duplicate routes during bootstrap and allows repeated registration of the same handler", async () => {
    @Get("/duplicate")
    class First {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @On({ method: "GET", path: "/duplicate" })
    class Second {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(EventModule, { handlers: [First, Second] }, { shared: true })
    @UseModule(HttpModule)
    class Duplicate {}
    await expect(bootstrap(Duplicate)).rejects.toThrow("Multiple HTTP handlers for GET /duplicate");

    @Module()
    @UseModule(EventModule, { handlers: [First, First] }, { shared: true })
    @UseModule(HttpModule)
    class Repeated {}
    await withHttp(Repeated, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/duplicate")).status).toBe(204);
      }),
    );
  });

  it("rejects multiple route decorators and does not discover unregistered handlers", async () => {
    class Handler {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    Get("/registered")(Handler);
    expect(() => Post("/other")(Handler)).toThrow("already has an HTTP route");
    @Module()
    @UseModule(EventModule, {}, { shared: true })
    @UseModule(HttpModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(send(app, "/registered"));
        expect(Exit.isFailure(exit)).toBe(true);
      }),
    );
  });
});
