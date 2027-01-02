import type { ApplicationSettings } from "@efkit/core";
import type { ModuleClass, ModuleContext } from "@efkit/core/contracts";
import type {
  AppMiddlewareEntry,
  EventContext,
  EventErrorContext,
  EventHandler,
  EventLifecycle,
} from "@efkit/events";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import {
  applyDecorators,
  createToken,
  Module,
  ModuleInfo,
  serviceKey,
  UseLayer,
  UseModule,
} from "@efkit/core";
import { LifecycleStore } from "@efkit/core/contracts";
import {
  EventBus,
  EventModule,
  Middleware,
  On as OnEvent,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { createChainHandler } from "@efkit/events/chain";
import {
  ByteSize,
  Cause,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Logger,
  Option,
  Path,
  PlatformError,
  Redacted,
  References,
  Schema,
  Stream,
} from "effect";
import {
  Etag,
  HttpEffect,
  HttpPlatform,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder, HttpApiSecurity } from "effect/http-api";
import * as NetAddress from "effect/net/NetAddress";
import { RateLimiter } from "effect/persistence";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { platformServices } from "#test-platform";
import type {
  HttpEventContext,
  HttpEventHandler,
  HttpPayloadContext,
  HttpPayloadOptions,
  RequestContext,
  RouteContext,
} from "../src/index.js";
import {
  Delete,
  BodyParser,
  LocalFileStorage,
  Get,
  Head,
  HttpModule,
  HttpMiddlewareId,
  HttpPayloadMiddleware,
  HttpRequestLifecycle,
  MultipartUploads,
  Options,
  Patch,
  Post,
  Put,
  Query,
  Trace,
  UseHttp,
} from "../src/index.js";

const Payload = <const P extends HttpPayloadOptions>(options: P) =>
  UseMiddleware(HttpPayloadMiddleware, options, { id: HttpMiddlewareId.payload });

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

const runUntil = Effect.fnUntraced(function* (
  application: Effect.Effect<void, unknown>,
  done: Effect.Effect<void, unknown, Scope.Scope>,
) {
  const fiber = yield* Effect.forkScoped(application);
  const result = yield* Effect.exit(Effect.raceFirst(done, Fiber.await(fiber)));
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
    return yield* Effect.failCause(exit.cause);
  }
  return yield* result;
}, Effect.scoped);

const isMiddleware = (
  settings: readonly AppMiddlewareEntry[] | ApplicationSettings | undefined,
): settings is readonly AppMiddlewareEntry[] => Array.isArray(settings);

function withHttp(
  root: ModuleClass,
  test: (app: HttpApp) => Effect.Effect<void, unknown, Scope.Scope>,
  provide?: (app: Effect.Effect<void, unknown>) => Effect.Effect<void, unknown>,
  /** The application's settings, or only its app-wide `events.middleware` list. */
  settings?: readonly AppMiddlewareEntry[] | ApplicationSettings,
) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const served = yield* Deferred.make<HttpApp, unknown>();
        const server = HttpServer.make({
          address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
          serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
        });
        const application = createApplication(
          root,
          isMiddleware(settings) ? { events: { middleware: settings } } : settings,
        ).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
          Effect.onExit((exit) =>
            Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
          ),
        );
        yield* runUntil(
          provide ? provide(application) : application,
          Deferred.await(served).pipe(Effect.flatMap(test)),
        );
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

function sendHandled(
  app: HttpApp,
  path: string,
  method = "GET",
  headers: Record<string, string> = {},
  peer = "127.0.0.1",
) {
  const request = HttpServerRequest.fromWeb(
    new Request(`http://localhost${path}`, { method, headers }),
  ).modify({ remoteAddress: Option.some(peer) });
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

function send(
  app: HttpApp,
  path: string,
  method = "GET",
  body?: string,
  headers?: Record<string, string>,
  peer?: string,
) {
  const request = new Request(`http://localhost${path}`, {
    method: method === "TRACE" ? "GET" : method,
    ...(body === undefined ? {} : { body }),
    ...(headers === undefined ? {} : { headers }),
  });
  if (method === "TRACE") {
    Object.defineProperty(request, "method", { value: method });
  }
  return Effect.scoped(
    app.pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        peer
          ? HttpServerRequest.fromWeb(request).modify({ remoteAddress: Option.some(peer) })
          : HttpServerRequest.fromWeb(request),
      ),
    ),
  );
}

function json(response: HttpServerResponse.HttpServerResponse) {
  return Effect.promise(() => HttpServerResponse.toWeb(response).json());
}

describe("HTTP event handlers", () => {
  it("replaces built-in payload and response middleware on an HTTP handler", async () => {
    const calls: string[] = [];
    @Middleware()
    class CustomPayload {
      @OnStage(HttpRequestLifecycle, "validate")
      validate(context: HttpEventContext, options: { value: string }) {
        calls.push("payload");
        context.payload = { value: options.value };
      }
    }
    @Middleware()
    class CustomResponse {
      @OnStage(HttpRequestLifecycle, "response")
      response() {
        calls.push("response");
      }
    }
    @Get("/replacement")
    @Payload({ query: Schema.Struct({ required: Schema.String }) })
    @UseMiddleware(
      CustomPayload,
      { value: "custom" },
      { id: HttpMiddlewareId.payload, replace: true },
    )
    @UseMiddleware(CustomResponse, undefined, { id: HttpMiddlewareId.response, replace: true })
    class Handler {
      handle(context: HttpEventContext) {
        return HttpServerResponse.jsonUnsafe(context.payload);
      }
    }
    @Module()
    @UseHttp({ handlers: [Handler] })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/replacement");
        expect(yield* json(response)).toEqual({ value: "custom" });
        expect(calls).toEqual(["payload", "response"]);
      }),
    );
  });

  it("runs a route handler in the Effect context of its module", async () => {
    class Salute extends Context.Service<Salute, { readonly text: string }>()("test/Salute") {}
    @Get("/salute")
    class SaluteHandler {
      *handle() {
        return HttpServerResponse.text((yield* Salute).text);
      }
    }
    @Module()
    @UseLayer({ token: Salute, use: { text: "hi" } })
    @UseHttp({ handlers: [SaluteHandler] })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/salute");
        expect(response.status).toBe(200);
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe("hi");
      }),
    );
  });

  it("uses a decorated event chain as an ordinary HTTP handler", async () => {
    const input = { body: Schema.Struct({ name: Schema.String }) };

    class CreateAccount {
      handle(context: HttpPayloadContext<typeof input>) {
        return { accountId: `account:${context.payload.body.name}` };
      }
    }

    class PrepareReply {
      handle(account: { accountId: string }) {
        return HttpServerResponse.jsonUnsafe(account, { status: 201 });
      }
    }

    @Middleware()
    class RegistrationHeaders {
      @OnStage(HttpRequestLifecycle, "result")
      result(context: HttpEventContext) {
        if (HttpServerResponse.isHttpServerResponse(context.result)) {
          context.result = HttpServerResponse.setHeader(context.result, "x-registration", "done");
        }
      }
    }

    const Register = createChainHandler(CreateAccount, PrepareReply);
    const RegisterHandler =
      applyDecorators(
        Post("/register"),
        Payload(input),
        UseMiddleware(RegistrationHeaders),
      )(Register) ?? Register;

    @Module()
    @UseLayer(CreateAccount)
    @UseLayer(PrepareReply)
    @UseHttp({ handlers: [RegisterHandler] })
    class Root {}

    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/register", "POST", '{"name":"Ada"}', {
          "content-type": "application/json",
        });
        expect(response.status).toBe(201);
        expect(response.headers["x-registration"]).toBe("done");
        expect(yield* json(response)).toEqual({ accountId: "account:Ada" });
      }),
    );
  });

  it.each([
    [undefined, "HTTP response stage must return an HttpServerResponse"],
    [false, "HTTP request must return an HttpServerResponse"],
  ] as const)(
    "preserves the response invariant with responseValidation=%s",
    async (responseValidation, message) => {
      const seen: string[] = [];
      const forbidden = new Error("Forbidden");
      @Middleware()
      class Auth {
        @OnStage(HttpRequestLifecycle, "request")
        authorize(context: HttpEventContext) {
          if (context.request.headers["x-allowed"] !== "yes") {
            throw forbidden;
          }
        }
        @OnStage(HttpRequestLifecycle, "guard")
        guard(context: RouteContext) {
          expect(context.payload).toBeUndefined();
          seen.push("guard");
        }
        @OnStage(HttpRequestLifecycle, "result")
        transform(context: HttpEventContext) {
          seen.push("result");
          context.result = { data: context.result };
        }
        @OnStage(HttpRequestLifecycle, "response")
        response(context: HttpEventContext) {
          seen.push("response");
          context.result = HttpServerResponse.jsonUnsafe(context.result);
          if (context.request.headers["x-break-response"] === "yes") {
            context.result = "invalid";
          }
        }
      }
      @Post("/lifecycle")
      @Payload({ body: Schema.Struct({ name: Schema.String }) })
      class Handler {
        handle(context: HttpEventContext) {
          seen.push("handle");
          return context.payload;
        }
      }
      @Module()
      @UseModule(EventModule.configure({ middleware: [Auth] }))
      @UseHttp({
        handlers: [Handler],
        ...(responseValidation === false && { responseValidation }),
      })
      class Root {}
      await withHttp(Root, (app) =>
        Effect.gen(function* () {
          const denied = yield* Effect.exit(
            send(app, "/lifecycle", "POST", "{", { "content-type": "application/json" }),
          );
          expect(Exit.isFailure(denied) && Cause.squash(denied.cause)).toBe(forbidden);
          expect(seen).toEqual([]);
          const response = yield* send(app, "/lifecycle", "POST", '{"name":"Ada"}', {
            "content-type": "application/json",
            "x-allowed": "yes",
          });
          expect(response.status).toBe(200);
          expect(yield* json(response)).toEqual({ data: { body: { name: "Ada" } } });
          expect(seen).toEqual(["guard", "handle", "result", "response"]);
          const invalid = yield* Effect.exit(
            send(app, "/lifecycle", "POST", '{"name":"Ada"}', {
              "content-type": "application/json",
              "x-allowed": "yes",
              "x-break-response": "yes",
            }),
          );
          expect(Exit.isFailure(invalid) && Cause.squash(invalid.cause)).toEqual(
            new TypeError(message),
          );
        }),
      );
    },
  );

  it("authenticates in the request stage and authorizes per route in guard", async () => {
    interface Principal {
      readonly name: string;
      readonly roles: readonly string[];
    }
    const Current = createToken<Principal>("test/principal");
    const users: Record<string, Principal> = {
      "user-token": { name: "Ada", roles: ["user"] },
      "admin-token": { name: "Root", roles: ["user", "admin"] },
    };
    const reject = (status: number) =>
      class extends Error implements HttpServerRespondable.Respondable {
        readonly [HttpServerRespondable.symbol] = () =>
          Effect.succeed(HttpServerResponse.empty({ status }));
      };
    const Unauthorized = reject(401);
    const Forbidden = reject(403);
    @Middleware()
    class Authenticate {
      @OnStage(HttpRequestLifecycle, "request")
      identify(context: HttpEventContext) {
        const header = context.request.headers["authorization"];
        if (header === undefined) {
          return;
        }
        const principal = users[header.replace(/^Bearer /, "")];
        if (principal === undefined) {
          throw new Unauthorized();
        }
        context.store.set(Current, principal);
      }
    }
    @Middleware()
    class RequireRole {
      @OnStage(HttpRequestLifecycle, "guard")
      check(context: HttpEventContext, options: { readonly role: string }) {
        if (!context.store.has(Current)) {
          throw new Unauthorized();
        }
        if (!context.store.get(Current).roles.includes(options.role)) {
          throw new Forbidden();
        }
      }
    }
    @Get("/public")
    class Open {
      handle() {
        return HttpServerResponse.text("open");
      }
    }
    @Get("/admin")
    @UseMiddleware(RequireRole, { role: "admin" })
    class Admin {
      handle(context: HttpEventContext) {
        return HttpServerResponse.text(`hello ${context.store.get(Current).name}`);
      }
    }
    @Module()
    @UseHttp({ handlers: [Open, Admin] })
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const status = (path: string, authorization?: string) =>
            Effect.map(
              sendHandled(app, path, "GET", authorization ? { authorization } : {}),
              (response) => response.status,
            );
          expect(yield* status("/public")).toBe(200);
          expect(yield* status("/admin")).toBe(401);
          expect(yield* status("/admin", "Bearer unknown")).toBe(401);
          expect(yield* status("/public", "Bearer unknown")).toBe(401);
          expect(yield* status("/admin", "Bearer user-token")).toBe(403);
          expect(yield* status("/admin", "Bearer admin-token")).toBe(200);
        }),
      undefined,
      [Authenticate],
    );
  });

  it("verifies basic and API-key credentials with Effect's security decoding", async () => {
    const Current = createToken<string>("test/credential-owner");
    const unauthorized = (challenge?: string) =>
      class extends Error implements HttpServerRespondable.Respondable {
        readonly [HttpServerRespondable.symbol] = () =>
          Effect.succeed(
            HttpServerResponse.empty({
              status: 401,
              ...(challenge === undefined ? {} : { headers: { "www-authenticate": challenge } }),
            }),
          );
      };
    const realm = "api@example.org";
    const BasicRequired = unauthorized(`Basic realm="${realm}", charset="UTF-8"`);
    const KeyRequired = unauthorized();
    const sha = (value: string) => createHash("sha256").update(value).digest("hex");
    const sameSecret = (left: string, right: string) => {
      const a = Buffer.from(sha(left));
      const b = Buffer.from(sha(right));
      return timingSafeEqual(a, b);
    };
    @Middleware()
    class Basic {
      @OnStage(HttpRequestLifecycle, "guard")
      check(context: HttpEventContext) {
        return Effect.gen(function* () {
          const { username, password } = yield* HttpApiBuilder.securityDecode(
            HttpApiSecurity.basic,
          ).pipe(Effect.provideService(HttpServerRequest.HttpServerRequest, context.request));
          if (username !== "Ada" || !sameSecret(Redacted.value(password), "secret")) {
            return yield* Effect.fail(new BasicRequired());
          }
          context.store.set(Current, username);
        });
      }
    }
    @Middleware()
    class ApiKey {
      @OnStage(HttpRequestLifecycle, "guard")
      check(context: HttpEventContext) {
        return Effect.gen(function* () {
          const key = yield* HttpApiBuilder.securityDecode(
            HttpApiSecurity.apiKey({ key: "x-api-key" }),
          ).pipe(Effect.provideService(HttpServerRequest.HttpServerRequest, context.request));
          if (!sameSecret(Redacted.value(key), "k-1")) {
            return yield* Effect.fail(new KeyRequired());
          }
          context.store.set(Current, "key-holder");
        });
      }
    }
    const route = (path: `/${string}`, middleware: new () => object) => {
      @Get(path)
      @UseMiddleware(middleware as never)
      class Handler {
        handle(context: HttpEventContext) {
          return HttpServerResponse.text(`hello ${context.store.get(Current)}`);
        }
      }
      return Handler;
    };
    @Module()
    @UseHttp({
      handlers: [route("/basic", Basic), route("/key", ApiKey)],
    })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const call = (path: string, headers: Record<string, string> = {}) =>
          sendHandled(app, path, "GET", headers);
        const basic = (credentials: string) => ({ authorization: `Basic ${btoa(credentials)}` });
        const denied = yield* call("/basic");
        expect(denied.status).toBe(401);
        expect(denied.headers["www-authenticate"]).toContain("Basic");
        expect((yield* call("/basic", basic("Ada:wrong"))).status).toBe(401);
        expect((yield* call("/basic", basic("Ada:secret"))).status).toBe(200);
        expect((yield* call("/key")).status).toBe(401);
        expect((yield* call("/key", { "x-api-key": "nope" })).status).toBe(401);
        expect((yield* call("/key", { "x-api-key": "k-1" })).status).toBe(200);
      }),
    );
  });

  it("hooks middleware passed to UseHttp onto its routes", async () => {
    const seen: string[] = [];
    @Middleware()
    class Stamp {
      @OnStage(HttpRequestLifecycle, "guard")
      guard() {
        seen.push("guard");
      }
    }
    @Get("/stamped")
    class Handler {
      handle() {
        seen.push("handle");
        return HttpServerResponse.text("ok");
      }
    }
    @Module()
    @UseHttp({ handlers: [Handler], middleware: [Stamp] })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/stamped")).status).toBe(200);
        expect(seen).toEqual(["guard", "handle"]);
      }),
    );
  });

  it("uses one routed context, keeps sibling guards local and authorizes misses", async () => {
    const calls: string[] = [];
    const forbidden = new Error("Forbidden");
    const parentValue = createToken<string>("parent");
    const parsedBody = createToken<unknown>("parsed body");
    let outer: (RequestContext & { principal?: string }) | undefined;
    @Middleware()
    class RequestAudit {
      @OnStage(HttpRequestLifecycle, "request")
      authorize(context: RequestContext & { principal?: string }) {
        calls.push("request");
        if (context.request.headers["authorization"] !== "allowed") {
          throw forbidden;
        }
        outer = context;
        context.principal = "Ada";
        context.store.set(parentValue, "request only");
        return Effect.gen(function* () {
          const route = yield* Effect.serviceOption(HttpRouter.RouteContext);
          expect(Option.isSome(route)).toBe(context.request.url !== "/missing");
          if (context.request.method === "POST") {
            context.store.set(parsedBody, yield* context.request.json);
          }
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              calls.push("release");
            }),
          );
        });
      }
      @OnStage(HttpRequestLifecycle, "response")
      response(context: RequestContext) {
        expect(context).toBe(outer);
        expect(HttpServerResponse.isHttpServerResponse(context.result)).toBe(true);
        context.result = HttpServerResponse.setStatus(
          context.result as HttpServerResponse.HttpServerResponse,
          202,
        );
        calls.push("response");
      }
    }
    @Middleware()
    class GlobalAudit {
      @OnStage(HttpRequestLifecycle, "request")
      request() {
        calls.push("global");
      }
    }
    @Middleware()
    class FeatureAudit {
      @OnStage(HttpRequestLifecycle, "request")
      request() {
        calls.push("feature.request");
      }
      @OnStage(HttpRequestLifecycle, "guard")
      guard(context: RouteContext & { principal?: string }) {
        expect(context).toBe(outer);
        expect(context.parent).toBeUndefined();
        expect(context.principal).toBe("Ada");
        expect(context.store.get(parentValue)).toBe("request only");
        expect(context.store.get(parsedBody)).toEqual({ value: "parsed in request" });
        expect(context.result).toBeUndefined();
        expect(context.module).toBe(Feature);
        calls.push("feature");
      }
    }
    @Middleware()
    class SiblingAudit {
      @OnStage(HttpRequestLifecycle, "guard")
      guard() {
        calls.push("sibling");
      }
    }
    @Post("/feature")
    class Handler {
      handle() {
        calls.push("handle");
        return Effect.as(
          Effect.addFinalizer(() =>
            Effect.sync(() => {
              calls.push("route.release");
            }),
          ),
          HttpServerResponse.text("feature"),
        );
      }
    }
    @Get("/sibling")
    class Sibling {
      handle() {
        calls.push("handle");
        return HttpServerResponse.text("sibling");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ middleware: [FeatureAudit] }))
    @UseHttp({ handlers: [Handler] })
    class Feature {}
    @Module()
    @UseModule(EventModule.configure({ middleware: [SiblingAudit] }))
    @UseHttp({ handlers: [Sibling] })
    class SiblingFeature {}
    @Module()
    @UseHttp({ handlers: [] })
    @UseModule(Feature)
    @UseModule(SiblingFeature)
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          expect(
            (yield* send(app, "/feature", "POST", '{"value":"parsed in request"}', {
              authorization: "allowed",
              "content-type": "application/json",
            })).status,
          ).toBe(202);
          expect(calls).toEqual([
            "global",
            "request",
            "feature.request",
            "feature",
            "handle",
            "response",
            "route.release",
            "release",
          ]);
          calls.length = 0;
          expect(
            (yield* send(app, "/sibling", "GET", undefined, { authorization: "allowed" })).status,
          ).toBe(202);
          expect(calls).toEqual(["global", "request", "sibling", "handle", "response", "release"]);
          calls.length = 0;
          const denied = yield* Effect.exit(send(app, "/missing"));
          expect(Exit.isFailure(denied) && Cause.squash(denied.cause)).toBe(forbidden);
          expect(calls).toEqual(["global", "request"]);
          calls.length = 0;
          expect(
            Exit.isFailure(
              yield* Effect.exit(
                send(app, "/missing", "GET", undefined, { authorization: "allowed" }),
              ),
            ),
          ).toBe(true);
          expect(calls).toEqual(["global", "request", "release"]);
        }),
      undefined,
      // Combined lifecycle: request-wide policies are app-wide.
      [GlobalAudit, RequestAudit],
    );
  });

  it("runs app-wide request middleware alongside an imported feature's local request hooks", async () => {
    const calls: string[] = [];
    @Middleware()
    class Global {
      @OnStage(HttpRequestLifecycle, "request")
      request() {
        calls.push("global");
      }
    }
    @Middleware()
    class Local {
      @OnStage(HttpRequestLifecycle, "request")
      request() {
        calls.push("local request");
      }
      @OnStage(HttpRequestLifecycle, "guard")
      guard() {
        calls.push("guard");
      }
    }
    @Get("/feature")
    class Handler {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(EventModule.configure({ middleware: [Local] }))
    @UseHttp({ handlers: [Handler] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          expect((yield* send(app, "/feature")).status).toBe(204);
          // Combined lifecycle: the feature's request hook runs on its own routes.
          expect(calls).toEqual(["global", "local request", "guard"]);
        }),
      undefined,
      [Global],
    );
  });

  it("reports route counts and enabled features without logging their configuration", async () => {
    const records: ReturnType<typeof Logger.formatStructured.log>[] = [];
    const logger = Logger.layer([
      Logger.make((options) => records.push(Logger.formatStructured.log(options))),
    ]);
    @Get("/hello")
    class Hello {
      handle() {
        return HttpServerResponse.text("hello");
      }
    }
    @Module()
    @UseHttp({ handlers: [Hello] }, { cors: { allowedOrigins: ["https://private.example"] } })
    class Root {
      onApplicationExecute() {
        return Deferred.succeed(done, undefined);
      }
    }
    const done = Deferred.makeUnsafe<void>();
    const server = HttpServer.make({
      address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
      serve: () => Effect.void,
    });
    await Effect.runPromise(
      runUntil(
        createApplication(Root, { app: { logger: { level: "Debug" } } }).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
          Effect.provide(logger),
        ),
        Deferred.await(done),
      ),
    );
    expect(records).toContainEqual(
      expect.objectContaining({ level: "INFO", message: "Listening on 127.0.0.1:3000" }),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        level: "DEBUG",
        message: "HTTP routes registered",
        annotations: expect.objectContaining({
          handlers: 1,
          endpoints: 0,
          manualRoutes: false,
          cors: true,
          rateLimit: false,
          staticFiles: false,
        }),
      }),
    );
    expect(JSON.stringify(records)).not.toContain("private.example");

    records.length = 0;
    @Module()
    @UseHttp(
      {
        handlers: [],
      },
      {
        static: { root: "/private/files" },
        rateLimit: { limit: 3, windowMs: 1000 },
      },
    )
    class WithFeatures {
      onApplicationExecute() {
        return Deferred.succeed(featuresDone, undefined);
      }
    }
    const featuresDone = Deferred.makeUnsafe<void>();
    const filesystem = FileSystem.layerNoop({});
    const platform = HttpPlatform.layer.pipe(Layer.provide([filesystem, Etag.layerWeak]));
    const limiter = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory));
    const services = Layer.mergeAll(filesystem, Path.layer, platform, limiter);
    await Effect.runPromise(
      runUntil(
        createApplication(WithFeatures, { app: { logger: { level: "Debug" } } }).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
          Effect.provide(Layer.mergeAll(services, logger)),
        ),
        Deferred.await(featuresDone),
      ),
    );
    expect(records).toContainEqual(
      expect.objectContaining({
        message: "HTTP routes registered",
        annotations: expect.objectContaining({
          handlers: 0,
          cors: false,
          rateLimit: true,
          staticFiles: true,
        }),
      }),
    );
    expect(JSON.stringify(records)).not.toContain("/private/files");
  });

  it("starts HTTP before later executions without blocking them", async () => {
    const calls: string[] = [];
    const ran = Deferred.makeUnsafe<void>();
    @Module()
    @UseHttp({ handlers: [] })
    class HttpFeature {
      onStartupReady() {
        calls.push("dependency ready");
      }
    }
    @Module({ deps: [HttpFeature] })
    @UseModule(HttpFeature)
    class Root {
      onApplicationExecute(_module: ModuleContext) {
        return Effect.sync(() => {
          calls.push("later execution");
          Deferred.doneUnsafe(ran, Effect.void);
        }).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() => Effect.sync(() => calls.push("execution interrupted"))),
        );
      }
      onStartupReady() {
        calls.push("ready");
      }
    }
    const server = HttpServer.make({
      address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
      serve: () =>
        Effect.acquireRelease(
          Effect.sync(() => {
            calls.push("server started");
          }),
          () =>
            Effect.sync(() => {
              calls.push("server stopped");
            }),
        ),
    });
    await Effect.runPromise(
      runUntil(
        createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
        Deferred.await(ran).pipe(
          Effect.tap(() =>
            Effect.sync(() =>
              expect(calls).toEqual([
                "server started",
                "dependency ready",
                "ready",
                "later execution",
              ]),
            ),
          ),
        ),
      ),
    );
    expect(calls).toEqual([
      "server started",
      "dependency ready",
      "ready",
      "later execution",
      "execution interrupted",
      "server stopped",
    ]);
  });

  it("waits for application readiness before dispatching requests", async () => {
    const release = Deferred.makeUnsafe<void>();
    let handled = false;
    @Get("/ready")
    class Handler {
      handle() {
        handled = true;
        return HttpServerResponse.text("ready");
      }
    }
    @Module()
    @UseHttp({ handlers: [Handler] })
    class Root {
      onStartupReady() {
        return Deferred.await(release);
      }
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const request = yield* send(app, "/ready").pipe(Effect.forkScoped);
        const beforeReady = yield* Fiber.await(request).pipe(Effect.timeoutOption("20 millis"));
        expect(Option.isNone(beforeReady)).toBe(true);
        expect(handled).toBe(false);
        yield* Deferred.succeed(release, undefined);
        expect((yield* Fiber.join(request)).status).toBe(200);
        expect(handled).toBe(true);
      }),
    );
  });

  it("starts and stops HTTP through scoped application execution", async () => {
    const calls: string[] = [];
    const server = HttpServer.make({
      address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
      serve: () =>
        Effect.acquireRelease(
          Effect.sync(() => calls.push("start")),
          () => Effect.sync(() => calls.push("stop")),
        ),
    });
    @Module({ visibility: "global" })
    @UseLayer(Layer.succeed(HttpServer.HttpServer)(server))
    class ServerServices {}
    @Module()
    @UseModule(ServerServices)
    @UseHttp({ handlers: [] })
    class Root {
      onStartupReady() {
        calls.push("ready");
      }
      onApplicationExecute(_module: ModuleContext) {
        expect(calls).toEqual(["start", "ready"]);
        return Deferred.succeed(done, undefined);
      }
    }
    const done = Deferred.makeUnsafe<void>();
    await Effect.runPromise(runUntil(createApplication(Root), Deferred.await(done)));
    expect(calls).toEqual(["start", "ready", "stop"]);
  });

  it.each(["startup", "execute", "callback", "dispose"] as const)(
    "preserves %s failures and disposes HTTP application resources",
    async (stage) => {
      const failure = new Error(`${stage} failed`);
      const calls: string[] = [];
      @Module()
      @UseHttp({ handlers: [] })
      class Root {
        onStartupReady() {
          if (stage === "startup") {
            throw failure;
          }
        }
        onApplicationExecute(module: ModuleContext) {
          expect(module.module).toBe(Root);
          if (stage === "execute") {
            throw failure;
          }
          return Deferred.succeed(executed, undefined);
        }
        onShutdownDispose() {
          calls.push("dispose");
          if (stage === "dispose") {
            throw failure;
          }
        }
      }
      const executed = Deferred.makeUnsafe<void>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: () =>
          Effect.acquireRelease(
            Effect.sync(() => calls.push("start")),
            () => Effect.sync(() => calls.push("stop")),
          ),
      });
      await expect(
        Effect.runPromise(
          runUntil(
            createApplication(Root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
            Deferred.await(executed).pipe(
              Effect.flatMap(() => (stage === "callback" ? Effect.fail(failure) : Effect.void)),
            ),
          ),
        ),
      ).rejects.toBe(failure);
      expect(calls).toEqual(["start", "stop", "dispose"]);
    },
  );

  it("applies CORS to preflight, routed responses and router failures", async () => {
    @Get("/hello")
    class Hello {
      handle() {
        return HttpServerResponse.text("hello");
      }
    }
    @Module()
    @UseHttp(
      {
        handlers: [Hello],
      },
      {
        cors: { allowedOrigins: ["https://example.com"], credentials: true },
      },
    )
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const headers = { origin: "https://example.com" };
        const preflight = yield* sendHandled(app, "/hello", "OPTIONS", {
          ...headers,
          "access-control-request-method": "GET",
        });
        expect(preflight.status).toBe(204);
        expect(preflight.headers["access-control-allow-origin"]).toBe("https://example.com");
        const response = yield* sendHandled(app, "/hello", "GET", headers);
        expect(response.headers["access-control-allow-credentials"]).toBe("true");
        const missing = yield* sendHandled(app, "/missing", "GET", headers);
        expect(missing.status).toBe(404);
        expect(missing.headers["access-control-allow-origin"]).toBe("https://example.com");
        const denied = yield* sendHandled(app, "/hello", "GET", {
          origin: "https://other.example",
        });
        expect(denied.headers["access-control-allow-origin"]).not.toBe("https://other.example");
      }),
    );
  });

  it("resolves server options from a generator that reads providers", async () => {
    const Origin = createToken<string>("origin");
    const Prefix = createToken<string>("http-prefix");
    @Get("/hello")
    class Hello {
      handle() {
        return HttpServerResponse.text("hello");
      }
    }
    @Module()
    @UseLayer(Origin, "https://example.com")
    @UseLayer({ token: Prefix, use: "/injected" })
    @UseHttp({ handlers: [Hello] }, function* () {
      return {
        cors: { allowedOrigins: [yield* serviceKey(Origin)] },
        server: { url: yield* serviceKey(Prefix) },
      };
    })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const preflight = yield* sendHandled(app, "/injected/hello", "OPTIONS", {
          origin: "https://example.com",
          "access-control-request-method": "GET",
        });
        expect(preflight.status).toBe(204);
        expect(preflight.headers["access-control-allow-origin"]).toBe("https://example.com");
        const response = yield* send(app, "/injected/hello");
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
          "hello",
        );
      }),
    );
  });

  it("serves static files through the Effect platform alongside decorated routes", async () => {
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
    const limiter = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory));
    const services = Layer.mergeAll(filesystem, Path.layer, platform, limiter);
    @Get("/api")
    class Api {
      handle() {
        return HttpServerResponse.text("api");
      }
    }
    @Module()
    @UseHttp(
      {
        handlers: [Api],
      },
      {
        static: { root: "/public", prefix: "/assets", cacheControl: "public, max-age=60" },
        rateLimit: { limit: 1, windowMs: 60_000 },
        headers: { "x-content-type-options": "nosniff" },
      },
    )
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const response = yield* sendHandled(app, "/assets/file.txt", "GET", {}, "10.0.0.1");
          expect(response.status).toBe(200);
          expect(response.headers["x-content-type-options"]).toBe("nosniff");
          expect(response.headers["content-type"]).toBe("text/plain; charset=utf-8");
          expect(response.headers["cache-control"]).toBe("public, max-age=60");
          expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
            "hello",
          );
          const limited = yield* sendHandled(app, "/api", "GET", {}, "10.0.0.1");
          expect(limited.status).toBe(429);
          expect(limited.headers["x-content-type-options"]).toBeUndefined();
          expect(limited.headers["x-frame-options"]).toBe("DENY");
          expect((yield* sendHandled(app, "/assets/file.txt", "HEAD", {}, "10.0.0.2")).status).toBe(
            200,
          );
          expect(
            (yield* sendHandled(app, "/assets/missing.txt", "GET", {}, "10.0.0.3")).status,
          ).toBe(404);
          expect(
            (yield* sendHandled(app, "/assets/%2e%2e%2fsecret.txt", "GET", {}, "10.0.0.4")).status,
          ).toBe(404);
          expect((yield* sendHandled(app, "/api", "GET", {}, "10.0.0.5")).status).toBe(200);
        }),
      (effect) => effect.pipe(Effect.provide(services)),
      { http: { headers: { "x-frame-options": "DENY" } } },
    );
  });

  it("rate limits all HTTP requests before event middleware, using the direct peer", async () => {
    let calls = 0;
    @Middleware()
    class DatabaseWork {
      @OnStage(HttpRequestLifecycle, "request")
      guard() {
        calls++;
      }
    }
    @Get("/hello")
    class Hello {
      handle() {
        return HttpServerResponse.text("hello");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ middleware: [DatabaseWork] }))
    @UseHttp(
      {
        handlers: [Hello],
      },
      {
        cors: { allowedOrigins: ["https://example.com"] },
        rateLimit: { limit: 1, windowMs: 60_000 },
      },
    )
    class Root {}
    const limiter = RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreMemory));
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const headers = { origin: "https://example.com", "x-forwarded-for": "1.1.1.1" };
          const accepted = yield* sendHandled(app, "/hello", "GET", headers, "10.0.0.1");
          expect(accepted.status).toBe(200);
          expect(accepted.headers["x-ratelimit-limit"]).toBe("1");
          expect(accepted.headers["x-ratelimit-remaining"]).toBe("0");
          expect(Number(accepted.headers["x-ratelimit-reset"])).toBeGreaterThan(0);
          const rejected = yield* sendHandled(
            app,
            "/hello",
            "GET",
            { ...headers, "x-forwarded-for": "2.2.2.2" },
            "10.0.0.1",
          );
          expect(rejected.status).toBe(429);
          expect(rejected.headers["retry-after"]).toBeDefined();
          expect(rejected.headers["x-ratelimit-limit"]).toBe("1");
          expect(rejected.headers["x-ratelimit-remaining"]).toBe("0");
          expect(rejected.headers["cache-control"]).toBe("no-store");
          expect(rejected.headers["access-control-allow-origin"]).toBe("https://example.com");
          expect(calls).toBe(1);
          expect((yield* sendHandled(app, "/missing", "GET", headers, "10.0.0.2")).status).toBe(
            404,
          );
          expect((yield* sendHandled(app, "/hello", "GET", headers, "10.0.0.2")).status).toBe(429);
          expect((yield* sendHandled(app, "/hello", "OPTIONS", headers, "10.0.0.3")).status).toBe(
            204,
          );
          const preflight = yield* sendHandled(app, "/hello", "OPTIONS", headers, "10.0.0.3");
          expect(preflight.status).toBe(429);
          expect(preflight.headers["access-control-allow-origin"]).toBe("https://example.com");
          expect(preflight.headers["retry-after"]).toBeDefined();
          expect(preflight.headers["x-ratelimit-limit"]).toBe("1");
          expect((yield* sendHandled(app, "/hello", "GET", headers, "10.0.0.4")).status).toBe(200);
          const concurrent = yield* Effect.all(
            Array.from({ length: 10 }, () =>
              sendHandled(app, "/hello", "GET", headers, "10.0.0.5"),
            ),
            { concurrency: "unbounded" },
          );
          expect(concurrent.filter((response) => response.status === 200)).toHaveLength(1);
          expect(concurrent.filter((response) => response.status === 429)).toHaveLength(9);
          expect(calls).toBe(4);
          const noPeer = yield* Effect.exit(send(app, "/hello"));
          expect(Exit.isFailure(noPeer)).toBe(true);
          if (Exit.isFailure(noPeer)) {
            expect(String(Cause.squash(noPeer.cause))).toContain("requires a peer address");
          }
        }),
      (effect) => effect.pipe(Effect.provide(limiter)),
    );
  });

  it("adds application and module headers, keeping a response's own and not inheriting", async () => {
    const failed = new Error("route failed");
    const recoverable = new Error("recover me");
    @Get("/own")
    class Own {
      handle() {
        return HttpServerResponse.text("own", { headers: { "x-frame-options": "SAMEORIGIN" } });
      }
    }
    @Get("/boom")
    class Boom {
      handle(): Effect.Effect<HttpServerResponse.HttpServerResponse, Error> {
        return Effect.fail(failed);
      }
    }
    @Get("/recovered")
    class Recovered {
      handle(): Effect.Effect<HttpServerResponse.HttpServerResponse, Error> {
        return Effect.fail(recoverable);
      }
    }
    @Get("/widget")
    class Widget {
      handle() {
        return HttpServerResponse.text("widget");
      }
    }
    @Get("/plain")
    class Plain {
      handle() {
        return HttpServerResponse.text("plain");
      }
    }
    class Recover {
      handle(context: EventErrorContext) {
        return context.input === recoverable
          ? HttpServerResponse.text("recovered", { status: 502 })
          : undefined;
      }
    }
    @Module()
    @UseHttp({ handlers: [Plain] })
    class Child {}
    @Module()
    @UseModule(Child)
    @UseHttp({ handlers: [Widget] }, { headers: { "X-Frame-Options": "SAMEORIGIN" } })
    @UseHttp({ handlers: [] }, { headers: { "cache-control": "no-store" } })
    class Embeddable {}
    @Module()
    @UseModule(Embeddable)
    @UseHttp({ handlers: [Own, Boom, Recovered], errorHandlers: [Recover] })
    class Root {}
    const settings = {
      http: { headers: { "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff" } },
    };
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const expected = {
            "/own": [200, "SAMEORIGIN"],
            "/boom": [500, "DENY"],
            "/recovered": [502, "DENY"],
            "/missing": [404, "DENY"],
            "/widget": [200, "SAMEORIGIN"],
            "/plain": [200, "DENY"],
          } as const;
          for (const [path, [status, frame]] of Object.entries(expected)) {
            const response = yield* sendHandled(app, path);
            expect(response.status).toBe(status);
            expect(response.headers["x-frame-options"]).toBe(frame);
            expect(response.headers["x-content-type-options"]).toBe("nosniff");
            expect(response.headers["cache-control"]).toBe(
              path === "/widget" ? "no-store" : undefined,
            );
          }
        }),
      undefined,
      settings,
    );
  });

  it("rejects unsafe and conflicting HTTP feature configuration during startup", async () => {
    @Module()
    @UseHttp({ handlers: [] }, { cors: { credentials: true } })
    class InvalidCors {}
    @Module()
    @UseHttp({ handlers: [] }, { static: { root: "/public", prefix: "/../private" } })
    class InvalidStatic {}
    @Module()
    @UseHttp({ handlers: [] }, { static: { root: "/public", index: "../private" } })
    class InvalidIndex {}
    @Module()
    @UseHttp({ handlers: [] }, { rateLimit: { limit: 0, windowMs: 1000 } })
    class InvalidLimit {}
    @Module()
    @UseHttp({ handlers: [] })
    class Served {}
    @Module()
    @UseHttp({ handlers: [] }, { cors: {} })
    class First {}
    @Module()
    @UseHttp({ handlers: [] }, { cors: {} })
    class Second {}
    @Module()
    @UseModule(First)
    @UseModule(Second)
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(InvalidCors))).rejects.toThrow(
      "require explicit allowed origins",
    );
    await expect(Effect.runPromise(createApplication(InvalidStatic))).rejects.toThrow(
      "static prefix",
    );
    await expect(Effect.runPromise(createApplication(InvalidIndex))).rejects.toThrow(
      "static index",
    );
    await expect(Effect.runPromise(createApplication(InvalidLimit))).rejects.toThrow(
      "positive safe integer",
    );
    const withHeaders = (headers: Record<string, string>) =>
      Effect.runPromise(createApplication(Served, { http: { headers } }));
    await expect(withHeaders({ "x-injected": "a\r\nset-cookie: b" })).rejects.toThrow(
      "without line breaks",
    );
    await expect(withHeaders({ "x frame": "DENY" })).rejects.toThrow("not a valid header name");
    await expect(
      withHeaders({ "X-Frame-Options": "DENY", "x-frame-options": "DENY" }),
    ).rejects.toThrow("configured twice");
    @Module()
    @UseHttp({ handlers: [] }, { headers: { "x-frame-options": "DENY" } })
    @UseHttp({ handlers: [] }, { headers: { "x-frame-options": "SAMEORIGIN" } })
    class ConflictingHeaders {}
    await expect(Effect.runPromise(createApplication(ConflictingHeaders))).rejects.toThrow(
      'Conflicting HTTP header "x-frame-options"',
    );
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      "configured only once",
    );
  });

  it("propagates limiter storage failures instead of treating them as rate-limit rejections", async () => {
    const reports: EventErrorContext[] = [];
    @OnError(Error)
    class Report {
      handle(context: EventErrorContext) {
        reports.push(context);
      }
    }
    const error = new RateLimiter.RateLimiterError({
      reason: new RateLimiter.RateLimitStoreError({ message: "store unavailable" }),
    });
    const limiter = Layer.effect(RateLimiter.RateLimiter)(
      Effect.map(RateLimiter.make, (service) => ({
        ...service,
        consume: () => Effect.fail(error),
      })),
    ).pipe(Layer.provide(RateLimiter.layerStoreMemory));
    @Get("/hello")
    class Hello {
      handle() {
        return HttpServerResponse.text("hello");
      }
    }
    @Module()
    @UseHttp(
      {
        handlers: [Hello],
        errorHandlers: [Report],
      },
      {
        cors: { allowedOrigins: ["https://example.com"] },
        rateLimit: { limit: 1, windowMs: 60_000 },
      },
    )
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            send(app, "/hello", "GET", undefined, undefined, "10.0.0.1"),
          );
          expect(Exit.isFailure(exit)).toBe(true);
          if (Exit.isFailure(exit)) {
            expect(Cause.squash(exit.cause)).toBe(error);
          }
          for (const method of ["GET", "OPTIONS"]) {
            const response = yield* sendHandled(
              app,
              "/hello",
              method,
              { origin: "https://example.com" },
              "10.0.0.1",
            );
            expect(response.status).toBe(500);
            expect(response.headers["access-control-allow-origin"]).toBe("https://example.com");
          }
          expect(reports).toHaveLength(3);
          for (const context of reports) {
            expect(context.input).toBe(error);
            expect(context.module).toBe(Root);
            expect(context.step).toBe("route");
          }
        }),
      (effect) => effect.pipe(Effect.provide(limiter)),
    );
  });

  it("maps a child route's failure to a response through the root's error handlers", async () => {
    const failure = new Error("route failed");
    @Get("/boom")
    class Boom {
      handle(): Effect.Effect<HttpServerResponse.HttpServerResponse, Error> {
        return Effect.fail(failure);
      }
    }
    class Recover {
      handle(context: EventErrorContext) {
        expect(context.module).toBe(Feature);
        expect(context.input).toBe(failure);
        return HttpServerResponse.text(`recovered: ${String(context.input)}`, { status: 502 });
      }
    }
    @Module()
    @UseHttp({ handlers: [Boom] })
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseHttp({ handlers: [], errorHandlers: [Recover] })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* sendHandled(app, "/boom");
        expect(response.status).toBe(502);
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
          "recovered: Error: route failed",
        );
      }),
    );
  });

  it("isolates HTTP lifecycle stages from ordinary events and supports the equivalent longhand", async () => {
    const calls: string[] = [];
    const OrdinaryLifecycle = { before: ["request"], after: [] } as const satisfies EventLifecycle;
    let bus: EventBus | undefined;
    const input = {
      body: { model: Schema.Struct({ name: Schema.String }), contentType: "application/json" },
    };
    @Middleware()
    class GlobalAudit {
      @OnStage(HttpRequestLifecycle, "request")
      @OnStage(OrdinaryLifecycle, "request")
      guard(context: EventContext) {
        calls.push(context.event.type.includes(".http.") ? "global-http" : "global-event");
      }
    }
    @Middleware()
    class EventAudit {
      @OnStage(OrdinaryLifecycle, "request")
      before() {
        calls.push("event-stage");
      }
    }
    @OnEvent("ping")
    @UseMiddleware(EventAudit)
    class PingHandler {
      handle() {
        calls.push("event-handler");
        return "pong";
      }
    }
    @Middleware()
    class HttpAudit {
      @OnStage(HttpRequestLifecycle, "validate")
      guard(context: HttpPayloadContext<typeof input>) {
        calls.push(`guard:${context.payload.body.name}`);
      }
    }
    @Middleware()
    class HttpResponseAudit {
      @OnStage(HttpRequestLifecycle, "response")
      response(context: RequestContext) {
        if (context.request.url.includes("/short")) {
          calls.push("response");
        }
      }
    }
    @Post("/short")
    @Payload(input)
    @UseMiddleware(HttpAudit)
    class Short {
      handle(context: HttpPayloadContext<typeof input>) {
        calls.push("http-handler");
        return HttpServerResponse.jsonUnsafe(context.payload.body);
      }
    }
    @Get("/long")
    class Long {
      handle() {
        return HttpServerResponse.text("long");
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [PingHandler],
        lifecycle: OrdinaryLifecycle,
      }),
    )
    @UseHttp({ handlers: [Short] }, { server: { url: "/api" } })
    class ShortFeature {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [Long], lifecycle: HttpRequestLifecycle }), {
      shared: true,
    })
    @UseModule(HttpModule.configure({ handlers: [Long], server: { url: "/api" } }))
    class LongFeature {}
    @Module()
    @UseModule(ShortFeature)
    @UseModule(LongFeature)
    @UseHttp({ handlers: [] })
    class Root {
      onStartupReady(module: ModuleContext) {
        bus = module.get(EventBus);
      }
    }
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          expect(
            yield* json(
              yield* send(app, "/api/short", "POST", '{"name":"Ada"}', {
                "content-type": "application/json",
              }),
            ),
          ).toEqual({ name: "Ada" });
          expect(calls).toEqual(["global-http", "guard:Ada", "http-handler", "response"]);
          expect(
            Exit.isFailure(
              yield* Effect.exit(
                send(app, "/api/short", "POST", '{"name":1}', {
                  "content-type": "application/json",
                }),
              ),
            ),
          ).toBe(true);
          expect(calls).toEqual([
            "global-http",
            "guard:Ada",
            "http-handler",
            "response",
            "global-http",
          ]);
          const long = yield* send(app, "/api/long");
          expect(yield* Effect.promise(() => HttpServerResponse.toWeb(long).text())).toBe("long");
          if (!bus) {
            throw new Error("Missing dispatcher");
          }
          expect(yield* bus.dispatchEffect("ping")).toBe("pong");
          expect(calls).toEqual([
            "global-http",
            "guard:Ada",
            "http-handler",
            "response",
            "global-http",
            "global-http",
            "global-event",
            "event-stage",
            "event-handler",
          ]);
        }),
      undefined,
      // Combined lifecycle: response-stage policies are app-wide.
      [GlobalAudit, HttpResponseAudit],
    );
  });

  it.each(["route", "module"] as const)(
    "rejects %s middleware stages unavailable to HTTP handlers",
    async (attachment) => {
      const ProcessLifecycle = { before: ["process"], after: [] } as const satisfies EventLifecycle;
      @Middleware()
      class WrongStage {
        @OnStage(ProcessLifecycle, "process")
        before() {}
      }
      class Handler {
        handle() {
          return HttpServerResponse.empty();
        }
      }
      Get("/wrong")(Handler);
      if (attachment === "route") {
        UseMiddleware(WrongStage)(Handler);
      }
      @Module()
      @UseHttp({ handlers: [Handler] })
      @UseModule(
        EventModule.configure({
          lifecycle: ProcessLifecycle,
          ...(attachment === "module" && { middleware: [WrongStage] }),
        }),
      )
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
        "Unknown middleware stage: process",
      );
    },
  );

  it("types stage-independent payloads without assuming validation", () => {
    expectTypeOf<HttpEventContext["payload"]>().toEqualTypeOf<unknown>();
    expectTypeOf<HttpEventContext<{ path: string }>["payload"]>().toEqualTypeOf<
      { path: string } | undefined
    >();
    expectTypeOf<HttpEventHandler>().toExtend<EventHandler<HttpEventContext>>();
    expectTypeOf<HttpEventHandler<HttpEventContext<{ path: string }>, string>>().toExtend<
      EventHandler<HttpEventContext<{ path: string }>, string>
    >();
  });

  it("keeps an unvalidated request body lazy and available as a request stream", async () => {
    @Post("/raw/:id")
    class Handler implements HttpEventHandler {
      handle(context: HttpEventContext) {
        return Effect.gen(function* () {
          expect(context.payload).toBeUndefined();
          expect((yield* HttpRouter.params).id).toBe("7");
          expect((yield* HttpServerRequest.ParsedSearchParams).q).toBe("yes");
          expect(context.request.headers["x-tenant"]).toBe("acme");
          const chunks = yield* context.request.stream.pipe(Stream.decodeText, Stream.runCollect);
          return HttpServerResponse.text(chunks.join(""));
        });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        using writes = vi.spyOn(LifecycleStore.prototype, "set");
        const response = yield* send(app, "/raw/7?q=yes", "POST", "raw body", {
          "x-tenant": "acme",
        });
        expect(writes).not.toHaveBeenCalled();
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
          "raw body",
        );
      }),
    );
  });

  it("keeps Schema.Unknown request bodies identical", async () => {
    const input = { body: Schema.Unknown };
    @Post("/unknown")
    @Payload(input)
    class Handler implements HttpEventHandler<HttpPayloadContext<typeof input>> {
      handle(context: HttpPayloadContext<typeof input>) {
        return HttpServerResponse.jsonUnsafe(context.payload);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: HttpRequestLifecycle,
      }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const body of ['{"nested":[1,true,null]}', "[1,2,3]", "null"]) {
          const response = yield* send(app, "/unknown", "POST", body, {
            "content-type": "application/json",
          });
          expect(yield* json(response)).toEqual({ body: JSON.parse(body) });
        }
      }),
    );
  });

  it("decodes location-specific models and exposes the declaration through getPayload", async () => {
    const inspected = Deferred.makeUnsafe<void>();
    class Identity extends Schema.Class<Identity>("Identity")({ id: Schema.FiniteFromString }) {}
    class Search extends Schema.Class<Search>("Search")({
      tag: Schema.Array(Schema.String),
    }) {}
    class Header extends Schema.Class<Header>("RequestHeaders")({ "x-tenant": Schema.String }) {}
    const input = {
      path: Identity,
      query: Search,
      header: Header,
      body: { model: Identity, contentType: "application/json" },
    };
    @Put("/users/:id")
    @Payload(input)
    class Handler implements HttpEventHandler<HttpPayloadContext<typeof input>> {
      handle(context: HttpPayloadContext<typeof input>) {
        expectTypeOf(context.payload.path.id).toEqualTypeOf<number>();
        expect(context.payload.path).toBeInstanceOf(Identity);
        expect(context.payload.body).toBeInstanceOf(Identity);
        expect(context.payload.path.id).toBe(7);
        expect(context.payload.query.tag).toEqual(["one", "two"]);
        expect(context.request.headers["content-type"]).toBe("application/json");
        return HttpServerResponse.jsonUnsafe(context.payload);
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: HttpRequestLifecycle,
      }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {
      onApplicationExecute(module: ModuleContext) {
        const graph = module.get(ModuleInfo).graph;
        const [route] = HttpModule.getRoutes(graph);
        expect(route).toMatchObject({ method: "PUT", path: "/users/:id", handler: Handler });
        const declared = HttpModule.getPayload(Handler, graph.metadata);
        expect(declared).toBe(input);
        expect(declared?.body && "model" in declared.body && declared.body.model).toBe(Identity);
        return Deferred.succeed(inspected, undefined);
      }
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        yield* Deferred.await(inspected);
        const response = yield* send(app, "/users/7?tag=one&tag=two", "PUT", '{"id":"8"}', {
          "content-type": "application/json",
          "x-tenant": "acme",
        });
        expect(yield* json(response)).toEqual({
          path: { id: 7 },
          query: { tag: ["one", "two"] },
          header: { "x-tenant": "acme" },
          body: { id: 8 },
        });
      }),
    );
  });

  it("keeps longhand metadata identical, leaves undeclared bodies lazy and skips handlers on validation failures", async () => {
    class Path extends Schema.Class<Path>("Path")({ id: Schema.FiniteFromString }) {}
    const input = { path: Path };
    const contexts: HttpEventContext[] = [];
    const originalPayloads: HttpEventContext["payload"][] = [];
    let handled = 0;
    @Middleware()
    class Observe {
      @OnStage(HttpRequestLifecycle, "guard")
      before(context: HttpEventContext) {
        contexts.push(context);
        originalPayloads.push(context.payload);
      }
    }
    @Post("/lazy/:id")
    @UseMiddleware(HttpPayloadMiddleware, input)
    class Handler {
      handle(context: HttpPayloadContext<typeof input>) {
        handled++;
        expectTypeOf<keyof typeof context.payload>().toEqualTypeOf<"path">();
        expect(Object.keys(context.payload)).toEqual(["path"]);
        expect(context.request.headers["x-tenant"]).toBe("acme");
        return Effect.map(context.request.text, (body) =>
          HttpServerResponse.jsonUnsafe({ path: context.payload.path, body }),
        );
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: HttpRequestLifecycle,
        middleware: [Observe],
      }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    expect(HttpModule.getPayload(Handler)).toBe(input);
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect(
          yield* json(
            yield* send(app, "/lazy/4?tag=one&tag=two", "POST", "not-json", {
              "x-tenant": "acme",
            }),
          ),
        ).toEqual({
          path: { id: 4 },
          body: "not-json",
        });
        const failed = yield* Effect.exit(send(app, "/lazy/invalid", "POST", "not-json"));
        expect(Exit.isFailure(failed)).toBe(true);
        if (Exit.isFailure(failed)) {
          expect(Schema.isSchemaError(Cause.squash(failed.cause))).toBe(true);
        }
        expect(handled).toBe(1);
        expect(contexts[1]?.payload).toBe(originalPayloads[1]);
        expect(contexts[1]?.payload).toBeUndefined();
        expect(contexts[0]?.payload).not.toBe(originalPayloads[0]);
        expect(originalPayloads[0]).toBeUndefined();
        expect(contexts[0]?.store).not.toBe(contexts[1]?.store);
        expect(contexts[0]?.event.id).not.toBe(contexts[1]?.event.id);
        expect(contexts[0]?.event).toMatchObject({
          source: "Root",
          subject: "POST:/lazy/:id",
          // A route is not a type segment: the event is a sanitized form of its identity.
          type: "com.efkit.http.post_lazy_id",
          time: expect.any(String),
        });
        expect(contexts[0]?.module).toBe(Root);
      }),
    );
  });

  it("isolates matched path and query values across concurrent requests", async () => {
    const input = {
      path: Schema.Struct({ id: Schema.FiniteFromString }),
      query: Schema.Struct({ q: Schema.String }),
    };
    @Get("/concurrent/:id")
    @Payload(input)
    class Handler {
      handle(context: HttpPayloadContext<typeof input>) {
        return Effect.gen(function* () {
          yield* Effect.yieldNow;
          return HttpServerResponse.jsonUnsafe(context.payload);
        });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler], lifecycle: HttpRequestLifecycle }), {
      shared: true,
    })
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const responses = yield* Effect.all(
          [send(app, "/concurrent/1?q=first"), send(app, "/concurrent/2?q=second")],
          { concurrency: "unbounded" },
        );
        expect(yield* Effect.all(responses.map(json))).toEqual([
          { path: { id: 1 }, query: { q: "first" } },
          { path: { id: 2 }, query: { q: "second" } },
        ]);
      }),
    );
  });

  it("requires the declared body media type and publishes no partially decoded payload", async () => {
    const input = {
      query: Schema.Struct({ q: Schema.FiniteFromString }),
      body: { model: Schema.Struct({ name: Schema.String }), contentType: "application/json" },
    };
    let handled = 0;
    let seen: HttpEventContext | undefined;
    let originalPayload: HttpEventContext["payload"];
    @Middleware()
    class Observe {
      @OnStage(HttpRequestLifecycle, "guard")
      before(context: HttpEventContext) {
        seen = context;
        originalPayload = context.payload;
      }
    }
    @Post("/body")
    @Payload(input)
    class Handler {
      handle(context: HttpPayloadContext<typeof input>) {
        handled++;
        expect(context.payload.query.q).toBe(7);
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Handler],
        lifecycle: HttpRequestLifecycle,
        middleware: [Observe],
      }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const [body, headers] of [
          ['{"name":"Ada"}', { "content-type": "text/plain" }],
          ["not-json", { "content-type": "application/json" }],
          ['{"name":1}', { "content-type": "application/json" }],
        ] as const) {
          expect(
            Exit.isFailure(yield* Effect.exit(send(app, "/body?q=7", "POST", body, headers))),
          ).toBe(true);
          expect(seen?.payload).toBe(originalPayload);
          expect(seen?.payload).toBeUndefined();
        }
        expect(handled).toBe(0);
        yield* send(app, "/body?q=7", "POST", '{"name":"Ada"}', {
          "content-type": "application/json; charset=utf-8",
        });
        expect(handled).toBe(1);
      }),
    );
  });

  it("decodes URL-encoded fields and repeated values with the declared schema", async () => {
    const input = {
      body: {
        model: Schema.Struct({
          name: Schema.String,
          tag: Schema.Array(Schema.String),
          age: Schema.FiniteFromString,
        }),
        contentType: "application/x-www-form-urlencoded",
      },
    };
    @Post("/form")
    @Payload(input)
    class Form {
      handle(context: HttpPayloadContext<typeof input>) {
        return HttpServerResponse.jsonUnsafe(context.payload.body);
      }
    }
    @Module()
    @UseHttp({ handlers: [Form] })
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const headers = { "content-type": "application/x-www-form-urlencoded; charset=utf-8" };
        expect(
          yield* json(yield* send(app, "/form", "POST", "name=Ada&tag=a&tag=b&age=42", headers)),
        ).toEqual({ name: "Ada", tag: ["a", "b"], age: 42 });
        expect(
          Exit.isFailure(
            yield* Effect.exit(send(app, "/form", "POST", "name=Ada&age=bad", headers)),
          ),
        ).toBe(true);
        expect(
          Exit.isFailure(
            yield* Effect.exit(
              send(app, "/form", "POST", "name=Ada", { "content-type": "text/plain" }),
            ),
          ),
        ).toBe(true);
      }),
    );
  });

  it("selects registered body parsers and lets handlers override them", async () => {
    class CustomParser extends BodyParser {
      parse(request: HttpServerRequest.HttpServerRequest) {
        return request.text.pipe(Effect.map((value) => ({ name: value.toUpperCase() })));
      }
    }
    class OverrideParser extends BodyParser {
      parse(request: HttpServerRequest.HttpServerRequest) {
        return request.text.pipe(Effect.map((value) => ({ name: `override:${value}` })));
      }
    }
    const parser = createToken<BodyParser>("test-parser");
    const schema = Schema.Struct({ name: Schema.String });
    const input = { body: schema };
    const override = { body: { model: schema, parser: OverrideParser } };
    @Post("/custom")
    @Payload(input)
    class Custom {
      handle(context: HttpPayloadContext<typeof input>) {
        expectTypeOf(context.payload.body.name).toEqualTypeOf<string>();
        return HttpServerResponse.jsonUnsafe(context.payload.body);
      }
    }
    @Post("/override")
    @Payload(override)
    class Override {
      handle(context: HttpPayloadContext<typeof override>) {
        return HttpServerResponse.jsonUnsafe(context.payload.body);
      }
    }
    @Post("/raw")
    class Raw {
      handle(context: HttpEventContext) {
        return context.request.text.pipe(Effect.map(HttpServerResponse.text));
      }
    }
    @Module()
    @UseLayer({ token: parser, use: CustomParser })
    @UseLayer(OverrideParser)
    @UseHttp(
      {
        handlers: [Custom, Override, Raw],
      },
      {
        bodyParser: { "application/x-custom": parser },
      },
    )
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect(
          yield* json(
            yield* send(app, "/custom", "POST", "ada", {
              "content-type": "application/x-custom; charset=utf-8",
            }),
          ),
        ).toEqual({ name: "ADA" });
        expect(
          yield* json(
            yield* send(app, "/custom", "POST", '{"name":"Ada"}', {
              "content-type": "application/problem+json",
            }),
          ),
        ).toEqual({ name: "Ada" });
        expect(
          yield* json(
            yield* send(app, "/override", "POST", "ada", {
              "content-type": "application/x-custom",
            }),
          ),
        ).toEqual({ name: "override:ada" });
        expect(
          Exit.isFailure(
            yield* Effect.exit(
              send(app, "/custom", "POST", "ada", {
                "content-type": "application/unknown",
              }),
            ),
          ),
        ).toBe(true);
        expect(Exit.isFailure(yield* Effect.exit(send(app, "/custom", "POST")))).toBe(true);
        const raw = yield* send(app, "/raw", "POST", "untouched", {
          "content-type": "application/unknown",
        });
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(raw).text())).toBe("untouched");
      }),
    );
  });

  it("rejects parser registrations without visible DI providers", async () => {
    const parser = createToken<BodyParser>("missing-parser");
    @Post("/missing")
    @Payload({ body: Schema.String })
    class Handler {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseHttp({ handlers: [Handler] }, { bodyParser: { "application/example": parser } })
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow();
  });

  it("uses the body parser configured by each handler's owner module", async () => {
    class FirstParser extends BodyParser {
      parse(request: HttpServerRequest.HttpServerRequest) {
        return request.text.pipe(Effect.map((value) => `first:${value}`));
      }
    }
    class SecondParser extends BodyParser {
      parse(request: HttpServerRequest.HttpServerRequest) {
        return request.text.pipe(Effect.map((value) => `second:${value}`));
      }
    }
    const first = createToken<BodyParser>("first");
    const second = createToken<BodyParser>("second");
    const input = { body: Schema.String };
    @Post("/first")
    @Payload(input)
    class First {
      handle(context: HttpPayloadContext<typeof input>) {
        return HttpServerResponse.text(context.payload.body);
      }
    }
    @Post("/second")
    @Payload(input)
    class Second {
      handle(context: HttpPayloadContext<typeof input>) {
        return HttpServerResponse.text(context.payload.body);
      }
    }
    @Module()
    @UseLayer({ token: first, use: FirstParser })
    @UseHttp({ handlers: [First] }, { bodyParser: { "application/example": first } })
    class FirstModule {}
    @Module()
    @UseLayer({ token: second, use: SecondParser })
    @UseHttp({ handlers: [Second] }, { bodyParser: { "application/example": second } })
    class SecondModule {}
    @Module()
    @UseModule(FirstModule)
    @UseModule(SecondModule)
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        for (const [path, expected] of [
          ["/first", "first:data"],
          ["/second", "second:data"],
        ] as const) {
          const response = yield* send(app, path, "POST", "data", {
            "content-type": "application/example",
          });
          expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
            expected,
          );
        }
      }),
    );
  });

  it("leaves multipart bodies unread unless the handler explicitly streams them", async () => {
    const query = { query: Schema.Struct({ q: Schema.String }) };
    const jsonBody = {
      body: { model: Schema.Struct({ name: Schema.String }), contentType: "application/json" },
    };
    let jsonHandled = false;
    @Post("/multipart")
    @Payload(query)
    class Upload implements HttpEventHandler<HttpPayloadContext<typeof query>> {
      handle(context: HttpPayloadContext<typeof query>) {
        return Effect.gen(function* () {
          const parts: Record<string, string> = {};
          yield* context.request.multipartStream.pipe(
            Stream.runForEach((part) =>
              part._tag === "Field"
                ? Effect.sync(() => {
                    parts[part.key] = part.value;
                  })
                : part.content.pipe(
                    Stream.decodeText,
                    Stream.runCollect,
                    Effect.map((chunks) => {
                      parts[part.key] = chunks.join("");
                    }),
                  ),
            ),
          );
          return HttpServerResponse.jsonUnsafe({ query: context.payload.query, parts });
        });
      }
    }
    @Post("/json")
    @Payload(jsonBody)
    class Json {
      handle() {
        jsonHandled = true;
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({ handlers: [Upload, Json], lifecycle: HttpRequestLifecycle }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Upload, Json] }))
    class Root {}
    const body = [
      "--boundary",
      'Content-Disposition: form-data; name="title"',
      "",
      "hello",
      "--boundary",
      'Content-Disposition: form-data; name="file"; filename="note.txt"',
      "Content-Type: text/plain",
      "",
      "file content",
      "--boundary--",
      "",
    ].join("\r\n");
    const headers = { "content-type": "multipart/form-data; boundary=boundary" };
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect(yield* json(yield* send(app, "/multipart?q=test", "POST", body, headers))).toEqual({
          query: { q: "test" },
          parts: { title: "hello", file: "file content" },
        });
        const request = new Request("http://localhost/json", { method: "POST", body, headers });
        const result = yield* Effect.exit(
          app.pipe(
            Effect.provideService(
              HttpServerRequest.HttpServerRequest,
              HttpServerRequest.fromWeb(request),
            ),
          ),
        );
        expect(Exit.isFailure(result)).toBe(true);
        if (Exit.isFailure(result)) {
          expect(Cause.squash(result.cause)).toBeInstanceOf(TypeError);
        }
        expect(request.bodyUsed).toBe(false);
        expect(jsonHandled).toBe(false);
      }),
    );
  });

  it("runs guarded multipart uploads with injected local storage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "efkit-http-upload-"));
    try {
      @Middleware()
      class Guard {
        @OnStage(HttpRequestLifecycle, "guard")
        check(context: HttpEventContext) {
          if (context.request.headers["x-allowed"] !== "yes") {
            throw new Error("Forbidden");
          }
        }
      }
      @Post("/upload")
      @UseMiddleware(Guard)
      class Upload {
        constructor(
          private readonly uploads: MultipartUploads,
          private readonly storage: LocalFileStorage,
        ) {}

        handle(context: HttpEventContext) {
          return this.uploads
            .process({
              parts: context.request.multipartStream,
              storage: this.storage,
              limits: { maxFiles: 1, maxFileSize: 64 },
            })
            .pipe(
              Effect.map((result) =>
                HttpServerResponse.jsonUnsafe({
                  fields: result.fields,
                  files: result.files.length,
                }),
              ),
            );
        }
      }
      @Module()
      @UseLayer(MultipartUploads)
      @UseLayer({
        token: LocalFileStorage,
        *use() {
          return new LocalFileStorage(directory);
        },
      })
      @UseLayer({
        token: Upload,
        *use() {
          const uploads = yield* serviceKey(MultipartUploads);
          const storage = yield* serviceKey(LocalFileStorage);
          return new Upload(uploads, storage);
        },
      })
      @UseHttp({ handlers: [Upload] })
      class Root {}
      const body = [
        "--boundary",
        'Content-Disposition: form-data; name="title"',
        "",
        "hello",
        "--boundary",
        'Content-Disposition: form-data; name="file"; filename="note.txt"',
        "Content-Type: text/plain",
        "",
        "content",
        "--boundary--",
        "",
      ].join("\r\n");
      await withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const headers = { "content-type": "multipart/form-data; boundary=boundary" };
            expect(
              Exit.isFailure(yield* Effect.exit(send(app, "/upload", "POST", body, headers))),
            ).toBe(true);
            expect(yield* Effect.promise(() => readdir(directory))).toEqual([]);
            expect(
              yield* json(
                yield* send(app, "/upload", "POST", body, {
                  ...headers,
                  "x-allowed": "yes",
                }),
              ),
            ).toEqual({ fields: { title: "hello" }, files: 1 });
          }).pipe(Effect.provide(platformServices())),
        (app) => app.pipe(Effect.provide(platformServices())),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects payload declarations with missing stages, duplicate bindings or unsupported media types", async () => {
    const input = { query: Schema.Struct({ q: Schema.String }) };
    @Get("/payload")
    @Payload(input)
    class Handler {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class MissingStage {}
    await expect(Effect.runPromise(createApplication(MissingStage))).rejects.toThrow(
      "Unknown middleware stage: validate",
    );
    UseMiddleware(HttpPayloadMiddleware, input)(Handler);
    expect(() => HttpModule.getPayload(Handler)).toThrow("multiple HTTP payload declarations");
    @Post("/unsupported")
    @Payload({ body: { model: Schema.String, contentType: "multipart/form-data" } })
    class Unsupported {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [Unsupported],
        lifecycle: HttpRequestLifecycle,
      }),
      { shared: true },
    )
    @UseModule(HttpModule.configure({ handlers: [Unsupported] }))
    class InvalidBody {}
    await expect(Effect.runPromise(createApplication(InvalidBody))).rejects.toThrow(
      "HTTP body contentType",
    );
  });

  it.each([
    ["text/plain", "hello", Schema.String, "hello"],
    [
      "application/vnd.efkit+json",
      '{"name":"Ada"}',
      Schema.Struct({ name: Schema.String }),
      { name: "Ada" },
    ],
  ] as const)(
    "decodes explicitly declared %s bodies",
    async (contentType, body, model, expected) => {
      const input = { body: { model, contentType } };
      @Post("/media")
      @Payload(input)
      class Handler {
        handle(context: HttpPayloadContext<typeof input>) {
          return HttpServerResponse.jsonUnsafe(context.payload.body);
        }
      }
      @Module()
      @UseModule(
        EventModule.configure({
          handlers: [Handler],
          lifecycle: HttpRequestLifecycle,
        }),
        { shared: true },
      )
      @UseModule(HttpModule.configure({ handlers: [Handler] }))
      class Root {}
      await withHttp(Root, (app) =>
        Effect.gen(function* () {
          const response = yield* send(app, "/media", "POST", body, {
            "content-type": contentType,
          });
          expect(yield* json(response)).toEqual(expected);
        }),
      );
    },
  );

  it("requires an explicitly visible EventModule instead of importing one implicitly", async () => {
    @Module()
    @UseModule(HttpModule)
    class Missing {}
    await expect(Effect.runPromise(createApplication(Missing))).rejects.toThrow(
      "requires inaccessible module: EventModule",
    );
    @Module()
    @UseModule(EventModule.configure({}))
    @UseModule(HttpModule)
    class Sibling {}
    await expect(Effect.runPromise(createApplication(Sibling))).rejects.toThrow(
      "requires inaccessible module: EventModule",
    );
  });

  it("uses factory DI, path/query/body data and existing scoped event middleware", async () => {
    const calls: string[] = [];
    const Lifecycle = { before: ["guard"], after: ["response"] } as const satisfies EventLifecycle;
    let before: HttpEventContext | undefined;
    class Users {
      get(id: string | undefined) {
        return { id, name: "Ada" };
      }
    }
    @Middleware()
    class Audit {
      @OnStage(Lifecycle, "guard")
      before(context: HttpEventContext) {
        before = context;
        calls.push("before");
        return Effect.acquireRelease(Effect.void, () =>
          Effect.sync(() => {
            calls.push("release");
          }),
        );
      }
      @OnStage(Lifecycle, "response")
      after(context: HttpEventContext) {
        expect(context).toBe(before);
        expect(calls).toEqual(["before", "handle"]);
        if (!HttpServerResponse.isHttpServerResponse(context.result)) {
          throw new TypeError("Expected a response");
        }
        context.result = HttpServerResponse.setHeader(context.result, "x-audit", "done");
        calls.push("after");
      }
    }
    @Post("/user/:id")
    @UseMiddleware(Audit)
    class GetUserHandler implements HttpEventHandler {
      constructor(private readonly users: Users) {}

      *handle(context: HttpEventContext) {
        expect(context).toBe(before);
        const current = yield* HttpServerRequest.HttpServerRequest;
        expect(current).toBe(context.request);
        expect(context.input).toBe(context.request);
        expect(context.payload).toBeUndefined();
        const params = yield* HttpRouter.params;
        const query = yield* HttpServerRequest.ParsedSearchParams;
        const body = yield* context.request.json;
        const user = this.users.get(params.id);
        calls.push("handle");
        return HttpServerResponse.jsonUnsafe(
          { ...user, body, url: context.request.url, query },
          { status: 201 },
        );
      }
    }
    @Module()
    @UseLayer(Users)
    @UseLayer({
      token: GetUserHandler,
      *use() {
        return new GetUserHandler(yield* serviceKey(Users));
      },
    })
    @UseModule(
      EventModule.configure({
        handlers: [GetUserHandler],
        lifecycle: Lifecycle,
      }),
    )
    @UseModule(HttpModule.configure({ handlers: [GetUserHandler] }))
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseModule(EventModule.configure({}), { shared: true })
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
    class Handler implements HttpEventHandler {
      async handle(context: HttpEventContext) {
        seen = context;
        return HttpServerResponse.empty({ status: 202 });
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Handler] }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/method/7", method)).status).toBe(202);
        expect(seen?.request.method).toBe(method);
        expect(seen?.request.url).toBe("/method/7");
        expect(seen?.payload).toBeUndefined();
      }),
    );
  });

  it("keeps module middleware local and ordinary events on the same dispatcher", async () => {
    const calls: string[] = [];
    const Lifecycle = { before: ["guard"], after: [] } as const satisfies EventLifecycle;
    let dispatcher: EventBus | undefined;
    @OnEvent("ping")
    class PingHandler {
      handle() {
        calls.push("ping");
        return "pong";
      }
    }
    @Middleware()
    class Local {
      @OnStage(Lifecycle, "guard")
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
    @UseModule(
      EventModule.configure({
        handlers: [First],
        lifecycle: Lifecycle,
        middleware: [Local],
      }),
    )
    @UseModule(HttpModule.configure({ handlers: [First] }))
    class FirstFeature {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [Second] }))
    @UseModule(HttpModule.configure({ handlers: [Second] }))
    class SecondFeature {}
    @Module()
    @UseModule(FirstFeature)
    @UseModule(SecondFeature)
    @UseModule(EventModule.configure({ handlers: [PingHandler] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [PingHandler] }))
    class Root {
      onStartupReady(module: ModuleContext) {
        dispatcher = module.get(EventBus);
      }
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        yield* send(app, "/first");
        yield* send(app, "/second");
        if (!dispatcher) {
          throw new Error("Missing dispatcher");
        }
        expect(yield* dispatcher.dispatchEffect("ping")).toBe("pong");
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
    @UseModule(EventModule.configure({ handlers: [User, UserHead] }), { shared: true })
    @UseModule(
      HttpModule.configure({
        handlers: [User, UserHead],
        routes: ManualRoutes,
        server: { url: "/api" },
      }),
    )
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        expect((yield* send(app, "/api/user/1", "HEAD")).status).toBe(204);
        expect(gets).toBe(0);
        yield* send(app, "/api/user/1");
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
    @UseModule(EventModule.configure({ handlers: [Failure, Invalid] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Failure, Invalid] }))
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
            if (path === "/failure") {
              expect(error).toBe(failure);
            } else {
              expect(String(error)).toContain(message);
            }
          }
        }
      }),
    );
  });

  it("cancels requests in the caller fiber and releases event resources", async () => {
    const entered = Deferred.makeUnsafe<void>();
    let released = false;
    const cleanup: string[] = [];
    @Middleware()
    class RequestResource {
      @OnStage(HttpRequestLifecycle, "request")
      acquire() {
        return Effect.acquireRelease(Effect.void, () => Effect.sync(() => cleanup.push("request")));
      }
    }
    @Get("/pending")
    class Pending {
      handle() {
        return Effect.gen(function* () {
          yield* Effect.acquireRelease(Effect.void, () =>
            Effect.sync(() => {
              released = true;
              cleanup.push("route");
            }),
          );
          yield* Deferred.succeed(entered, undefined);
          return yield* Effect.never;
        });
      }
    }
    @Module()
    // HTTP routes declare the combined lifecycle to carry its stages.
    @UseModule(EventModule.configure({ handlers: [Pending], lifecycle: HttpRequestLifecycle }), {
      shared: true,
    })
    @UseHttp({ handlers: [Pending] })
    class Root {}
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const request = yield* Effect.forkScoped(send(app, "/pending"));
          yield* Deferred.await(entered);
          yield* Fiber.interrupt(request);
          expect(released).toBe(true);
          expect(cleanup).toEqual(["route", "request"]);
        }),
      undefined,
      [RequestResource],
    );
  });

  it("mounts each module's handlers under its server URL on one router", async () => {
    const inspected = Deferred.makeUnsafe<void>();
    @Get("/")
    class First {
      handle() {
        return HttpServerResponse.text("first");
      }
    }
    @Get("/")
    class Second {
      handle() {
        return HttpServerResponse.text("second");
      }
    }
    @Get("/item/:id")
    class Item {
      *handle() {
        return HttpServerResponse.jsonUnsafe(yield* HttpRouter.params);
      }
    }
    @Get("*")
    class Wildcard {
      handle() {
        return HttpServerResponse.text("wildcard");
      }
    }
    @Get("/unprefixed")
    class Unprefixed {
      handle() {
        return HttpServerResponse.text("unprefixed");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [First, Item] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [First, Item], server: { url: "/first/" } }))
    class FirstFeature {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [Second] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Second], server: { url: "/second" } }))
    class SecondFeature {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [Wildcard] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Wildcard], server: { url: "/catch" } }))
    class WildcardFeature {}
    @Module()
    @UseModule(EventModule.configure({ handlers: [Unprefixed] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Unprefixed], server: { url: "/" } }))
    class OtherFeature {}
    @Module()
    @UseModule(FirstFeature)
    @UseModule(SecondFeature)
    @UseModule(WildcardFeature)
    @UseModule(OtherFeature)
    class Root {
      onApplicationExecute(module: ModuleContext) {
        const graph = module.get(ModuleInfo).graph;
        expect(HttpModule.getRoutes(graph).map(({ path }) => path)).toEqual(
          expect.arrayContaining([
            "/first/",
            "/first/item/:id",
            "/catch/*",
            "/second/",
            "/unprefixed",
          ]),
        );
        return Deferred.succeed(inspected, undefined);
      }
    }
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        yield* Deferred.await(inspected);
        for (const [path, expected] of [
          ["/first/", "first"],
          ["/second/", "second"],
          ["/unprefixed", "unprefixed"],
          ["/catch/other", "wildcard"],
        ] as const) {
          const response = yield* send(app, path);
          expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
            expected,
          );
        }
        expect(yield* json(yield* send(app, "/first/item/7"))).toEqual({ id: "7" });
        expect(Exit.isFailure(yield* Effect.exit(send(app, "/item/7")))).toBe(true);
      }),
    );
  });

  it("rejects collisions after applying module server URLs", async () => {
    @Get("/users")
    class First {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Get("/v1/users")
    class Second {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [First] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [First], server: { url: "/v1" } }))
    class Feature {}
    @Module()
    @UseModule(Feature)
    @UseModule(EventModule.configure({ handlers: [Second] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Second] }))
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Multiple HTTP handlers for GET /v1/users",
    );
  });

  it("routes percent-encoded server URLs using their decoded path", async () => {
    @Get("/item")
    class Handler {
      handle() {
        return HttpServerResponse.text("encoded");
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [Handler] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [Handler], server: { url: "/caf%C3%A9" } }))
    class Root {}
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const response = yield* send(app, "/caf%C3%A9/item");
        expect(yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())).toBe(
          "encoded",
        );
      }),
    );
  });

  it.each([
    "https://example.com/api",
    "api",
    "//example.com",
    "/api?x=1",
    "/api/{version}",
    "/api;version=1",
    "/api/%2F",
    "/api/%FF",
  ])("rejects unsupported module server URL %s", async (url) => {
    @Module()
    @UseModule(EventModule.configure({}), { shared: true })
    @UseModule(HttpModule.configure({ server: { url } }))
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "HttpModule server URL",
    );
  });

  it("rejects conflicting server URLs on the same module", async () => {
    @Module()
    @UseModule(EventModule.configure({}), { shared: true })
    @UseModule(HttpModule.configure({ server: { url: "/one" } }))
    @UseModule(HttpModule.configure({ server: { url: "/two" } }))
    class Root {}
    await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
      "Conflicting HTTP server URLs for Root",
    );
  });

  it.each([false, true])(
    "rejects the obsolete servers option (server supplied: %s)",
    async (hasServer) => {
      class ManualRoutes {
        register() {
          return Effect.void;
        }
      }
      const options = {
        servers: [{ url: "/old" }],
        routes: ManualRoutes,
        ...(hasServer ? { server: { url: "/new" } } : {}),
      };
      @Module()
      @UseModule(EventModule.configure({}), { shared: true })
      @UseModule(HttpModule.configure(options))
      class Root {}
      await expect(Effect.runPromise(createApplication(Root))).rejects.toThrow(
        "servers was replaced by server",
      );
    },
  );

  it("rejects duplicate routes during startup and allows repeated registration of the same handler", async () => {
    @Get("/duplicate")
    class First {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Get("/duplicate")
    class Second {
      handle() {
        return HttpServerResponse.empty();
      }
    }
    @Module()
    @UseModule(EventModule.configure({ handlers: [First, Second] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [First, Second] }))
    class Duplicate {}
    await expect(Effect.runPromise(createApplication(Duplicate))).rejects.toThrow(
      "Multiple HTTP handlers for GET /duplicate",
    );

    @Module()
    @UseModule(EventModule.configure({ handlers: [First, First] }), { shared: true })
    @UseModule(HttpModule.configure({ handlers: [First, First] }))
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
    expect(() => Post("/other")(Handler)).toThrow("already has an @On declaration");
    @Module()
    @UseModule(EventModule.configure({}), { shared: true })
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
