import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { createApplication } from "@efkit/app";
import { createToken, Module } from "@efkit/core";
import { UseMiddleware } from "@efkit/events";
import {
  Cause,
  Deferred,
  Effect,
  Exit,
  Layer,
  Logger,
  Redacted,
  References,
  Schema,
  Scope,
} from "effect";
import { Mac, SecureRandom, Signature } from "effect/crypto";
import {
  HttpEffect,
  HttpServer,
  HttpServerRequest,
  HttpServerRespondable,
  HttpServerResponse,
} from "effect/http";
import { Jwk, Jwt } from "effect/jose";
import * as NetAddress from "effect/net/NetAddress";
import { TestClock } from "effect/testing";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { HttpEventContext, HttpJwtBearerOptions, HttpPayloadContext } from "../src/index.js";
import {
  Get,
  HttpJwtBearerMiddleware,
  HttpMiddlewareId,
  HttpPayloadMiddleware,
  Post,
  UseHttp,
} from "../src/index.js";

type HttpApp = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;
type Response = HttpServerResponse.HttpServerResponse;
type Principal = { readonly sub: string };

interface KeyRing {
  readonly a: Jwk.KeyPair;
  readonly b: Jwk.KeyPair;
  readonly other: Jwk.KeyPair;
  readonly es: Jwk.KeyPair;
  readonly hmac: Jwk.SecretKey<"HS256">;
}

const SUBJECT = "subject-7f3a9c";
const NOW = Date.UTC(2026, 0, 1);
const ISSUER_A = "https://auth-a.example";
const ISSUER_B = "https://auth-b.example";
const Principal = createToken<Principal>("test/principal");
const Other = createToken<unknown>("test/unrelated");
const crypto = Layer.mergeAll(Signature.layerWebCrypto, Mac.layerWebCrypto).pipe(
  Layer.provideMerge(SecureRandom.layerWebCrypto),
);
const Claims = Schema.Struct({
  sub: Schema.String,
  iss: Schema.String,
  aud: Schema.String,
  exp: Schema.optionalKey(Schema.Finite),
  role: Schema.optionalKey(Schema.String),
});
type Claims = typeof Claims.Type;

const prepareKeys = Effect.gen(function* () {
  const generate = (algorithm: "RS256" | "ES256", kid: string) =>
    Jwk.generateKeyPair({ algorithm, kid });
  const secret = yield* Jwk.generateSecret("HS256", { kid: "signing-1" });
  return {
    a: yield* generate("RS256", "signing-1"),
    b: yield* generate("RS256", "signing-1"),
    other: yield* generate("RS256", "retired-1"),
    es: yield* generate("ES256", "signing-1"),
    hmac: yield* Jwk.importSecret(secret, "HS256"),
  } satisfies KeyRing;
});

let keyRing: Promise<KeyRing> | undefined;
const keys = () => (keyRing ??= Effect.runPromise(Effect.provide(prepareKeys, crypto)));

function claims(iss: string, aud: string): Claims {
  return { sub: SUBJECT, iss, aud, exp: NOW / 1000 + 3600, role: "admin" };
}

const withoutExpiry = ({ exp: _exp, ...rest }: Claims) => rest;

function signedBy(pair: Jwk.KeyPair, algorithm: "RS256" | "ES256", claims: Claims) {
  return Effect.gen(function* () {
    const key = yield* Jwk.importPrivate(pair.privateKey, algorithm);
    return Redacted.value(yield* Jwt.sign(Claims, claims, key));
  }).pipe(Effect.provide(crypto));
}

const hmacSigned = (key: Jwk.SecretKey<"HS256">, claims: Claims) =>
  Effect.map(Jwt.sign(Claims, claims, key), Redacted.value).pipe(Effect.provide(crypto));

function rsa(pair: Jwk.KeyPair): Extract<Jwk.PublicJwk, { readonly kty: "RSA" }> {
  const { publicKey } = pair;
  if (publicKey.kty !== "RSA") {
    throw new TypeError("expected an RSA key pair");
  }
  return publicKey;
}

const policy = (
  pair: Jwk.KeyPair,
  issuer = ISSUER_A,
  audience = "api-a",
  principal: Token<Principal> = Principal,
): HttpJwtBearerOptions => ({ keys: [pair.publicKey], issuer, audience, principal });

type Init = Omit<RequestInit, "headers"> & { headers?: Record<string, string> };

const bearer = (token: string, init: Init = {}): Init => ({
  ...init,
  headers: { ...init.headers, authorization: `Bearer ${token}` },
});

function application(...handlers: readonly HandlerClass[]): ModuleClass {
  class Root {}
  Module()(Root);
  UseHttp({ handlers })(Root);
  return Root;
}

function guardedHandler(
  path: `/${string}`,
  options: HttpJwtBearerOptions,
  handle: (context: HttpEventContext) => Response,
): HandlerClass {
  class Handler {
    handle(context: HttpEventContext) {
      return handle(context);
    }
  }
  Get(path)(Handler);
  UseMiddleware(HttpJwtBearerMiddleware, options)(Handler);
  return Handler;
}

/** A protected route that reports how many times its handler ran. */
function countedRoute(options: HttpJwtBearerOptions) {
  let handled = 0;
  const Root = application(
    guardedHandler("/me", options, () => {
      handled++;
      return HttpServerResponse.text("ok");
    }),
  );
  return { Root, handled: () => handled };
}

const quiet = (self: Effect.Effect<void, unknown>) =>
  Effect.provideService(self, References.MinimumLogLevel, "None");

type LogRecord = ReturnType<typeof Logger.formatStructured.log>;

/** Captures every log the application emits from debug level up. */
function recorded() {
  const records: LogRecord[] = [];
  const provide = (self: Effect.Effect<void, unknown>) =>
    self.pipe(
      Effect.provideService(References.MinimumLogLevel, "Debug"),
      Effect.provide(
        Logger.layer([
          Logger.make((options) => records.push(Logger.formatStructured.log(options))),
        ]),
      ),
    );
  return { records, provide };
}

/** Boots `root` on the in-memory server under a controlled clock fixed at `NOW`. */
function withHttp(
  root: ModuleClass,
  test: (app: HttpApp) => Effect.Effect<void, unknown>,
  provide: (self: Effect.Effect<void, unknown>) => Effect.Effect<void, unknown> = quiet,
) {
  return Effect.runPromise(
    Effect.provide(
      provide(
        Effect.scoped(
          Effect.gen(function* () {
            const served = yield* Deferred.make<HttpApp, unknown>();
            const server = HttpServer.make({
              address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
              serve: (app) => Deferred.succeed(served, app).pipe(Effect.asVoid),
            });
            const startup = createApplication(root).pipe(
              Effect.provideService(HttpServer.HttpServer, server),
              Effect.onExit((exit) =>
                Exit.isFailure(exit) ? Deferred.failCause(served, exit.cause) : Effect.void,
              ),
            );
            yield* startup.pipe(Effect.forkScoped);
            const app = yield* Deferred.await(served);
            yield* TestClock.setTime(NOW);
            yield* test(app);
          }),
        ),
      ),
      TestClock.layer(),
    ),
  );
}

const request = (path: string, init: RequestInit) =>
  HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, init));

/** Runs the app as a plain effect: failures stay failures. */
function send(app: HttpApp, path: string, init: RequestInit = {}) {
  return Effect.scoped(
    Effect.provideService(app, HttpServerRequest.HttpServerRequest, request(path, init)),
  );
}

/** Runs the app through the server's handler: failures become responses. */
function sendHandled(app: HttpApp, path: string, init: RequestInit = {}) {
  return Effect.scoped(
    Effect.gen(function* () {
      const response = yield* Deferred.make<Response>();
      yield* HttpEffect.toHandled(app, (_, result) => Deferred.succeed(response, result)).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request(path, init)),
        Effect.exit,
      );
      return yield* Deferred.await(response);
    }),
  );
}

const status = (app: HttpApp, path: string, init: RequestInit = {}) =>
  Effect.map(sendHandled(app, path, init), (response) => response.status);

const body = (response: Response, read: "json" | "text") =>
  Effect.promise(() => HttpServerResponse.toWeb(response)[read]());

describe("HTTP JWT bearer", () => {
  it("admits a locally signed token and installs only the verified subject", async () => {
    const ring = await keys();
    const installed: Principal[] = [];
    const Root = application(
      guardedHandler("/me", policy(ring.a), (context) => {
        const principal = context.store.get(Principal);
        expectTypeOf(principal).toEqualTypeOf<{ readonly sub: string }>();
        expect(context.store.has(Other)).toBe(false);
        installed.push(principal);
        return HttpServerResponse.jsonUnsafe(principal);
      }),
    );
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const token = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        for (const scheme of ["Bearer", "bearer", "BEARER"]) {
          const response = yield* send(app, "/me", {
            headers: { authorization: `${scheme} ${token}` },
          });
          expect(response.status).toBe(200);
          expect(yield* body(response, "json")).toEqual({ sub: SUBJECT });
        }
        expect(installed).toEqual([{ sub: SUBJECT }, { sub: SUBJECT }, { sub: SUBJECT }]);
      }),
    );
  });

  it("answers missing, malformed and joined credentials with 401 and a Bearer challenge", async () => {
    const ring = await keys();
    const { Root, handled } = countedRoute(policy(ring.a));
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const token = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        const rejected: readonly [string, RequestInit][] = [
          ["missing", {}],
          ["empty", { headers: { authorization: "" } }],
          ["scheme only", { headers: { authorization: "Bearer" } }],
          ["other scheme", { headers: { authorization: `Basic ${token}` } }],
          ["no scheme", { headers: { authorization: token } }],
          [
            "two header values",
            {
              headers: [
                ["authorization", `Bearer ${token}`],
                ["authorization", `Bearer ${token}`],
              ],
            },
          ],
          ["comma list", { headers: { authorization: `Bearer ${token}, ${token}` } }],
          ["two credentials", { headers: { authorization: `Bearer ${token} ${token}` } }],
          ["comma inside", { headers: { authorization: `Bearer ${token},${token}` } }],
        ];
        for (const [label, init] of rejected) {
          const response = yield* sendHandled(app, "/me", init);
          expect(response.status, label).toBe(401);
          expect(response.headers["www-authenticate"], label).toBe("Bearer");
          expect(yield* body(response, "text"), label).toBe("");
        }
        const exit = yield* Effect.exit(send(app, "/me"));
        expect(Exit.isFailure(exit)).toBe(true);
        if (Exit.isFailure(exit)) {
          const error = Cause.squash(exit.cause);
          expect(HttpServerRespondable.isRespondable(error)).toBe(true);
          expect(String(error)).toBe("JwtBearerUnauthorizedError: Unauthorized");
        }
        expect(handled()).toBe(0);
      }),
    );
  });

  it("rejects forged, unknown-key and disallowed-algorithm credentials", async () => {
    const ring = await keys();
    const { Root, handled } = countedRoute(policy(ring.a));
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const valid = claims(ISSUER_A, "api-a");
        const token = yield* signedBy(ring.a, "RS256", valid);
        const [header, , signature] = token.split(".") as [string, string, string];
        const forged = [
          header,
          Buffer.from(JSON.stringify({ ...valid, sub: "mallory" })).toString("base64url"),
          signature,
        ].join(".");
        const rejected: readonly [string, string][] = [
          ["forged payload", forged],
          ["unknown kid", yield* signedBy(ring.other, "RS256", valid)],
          ["ES256 with a configured kid", yield* signedBy(ring.es, "ES256", valid)],
          ["HS256 with a configured kid", yield* hmacSigned(ring.hmac, valid)],
        ];
        for (const [label, credential] of rejected) {
          const response = yield* sendHandled(app, "/me", bearer(credential));
          expect(response.status, label).toBe(401);
          expect(response.headers["www-authenticate"], label).toBe("Bearer");
        }
        expect(yield* status(app, "/me", bearer(token))).toBe(200);
        expect(handled()).toBe(1);
      }),
    );
  });

  it("rejects expired and missing-expiry credentials against the controlled clock", async () => {
    const ring = await keys();
    const { Root, handled } = countedRoute(policy(ring.a));
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const live = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        const noExpiry = yield* signedBy(ring.a, "RS256", withoutExpiry(claims(ISSUER_A, "api-a")));
        expect(yield* status(app, "/me", bearer(live))).toBe(200);
        yield* TestClock.adjust("59 minutes");
        expect(yield* status(app, "/me", bearer(live))).toBe(200);
        yield* TestClock.adjust("2 minutes");
        expect(yield* status(app, "/me", bearer(live))).toBe(401);
        expect(yield* status(app, "/me", bearer(noExpiry))).toBe(401);
        expect(handled()).toBe(2);
      }),
    );
  });

  it("rejects credentials for another issuer or audience", async () => {
    const ring = await keys();
    const { Root, handled } = countedRoute(policy(ring.a));
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const rejected: readonly [string, string][] = [
          ["wrong issuer", yield* signedBy(ring.a, "RS256", claims(ISSUER_B, "api-a"))],
          ["wrong audience", yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-b"))],
        ];
        for (const [label, credential] of rejected) {
          expect(yield* status(app, "/me", bearer(credential)), label).toBe(401);
        }
        expect(handled()).toBe(0);
      }),
    );
  });

  it("skips the handler and body decoding when the credential fails", async () => {
    const ring = await keys();
    const input = {
      body: { model: Schema.Struct({ name: Schema.String }), contentType: "application/json" },
    };
    let handled = 0;
    class Items {
      handle(context: HttpPayloadContext<typeof input>) {
        handled++;
        return HttpServerResponse.jsonUnsafe(context.payload.body);
      }
    }
    Post("/items")(Items);
    UseMiddleware(HttpPayloadMiddleware, input, { id: HttpMiddlewareId.payload })(Items);
    UseMiddleware(HttpJwtBearerMiddleware, policy(ring.a))(Items);
    const Root = application(Items);
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const token = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        const post = (credential: string, json: string) =>
          bearer(credential, {
            method: "POST",
            body: json,
            headers: { "content-type": input.body.contentType },
          });
        const validJson = '{"name":"Ada"}';
        const denied = yield* sendHandled(app, "/items", post("not-a-token", "{"));
        expect(denied.status).toBe(401);
        const skipped = yield* Effect.exit(send(app, "/items", post("not-a-token", '{"name":1}')));
        expect(Exit.isFailure(skipped)).toBe(true);
        if (Exit.isFailure(skipped)) {
          expect(Schema.isSchemaError(Cause.squash(skipped.cause))).toBe(false);
          expect(HttpServerRespondable.isRespondable(Cause.squash(skipped.cause))).toBe(true);
        }
        const undecodable = yield* Effect.exit(send(app, "/items", post(token, '{"name":1}')));
        expect(Exit.isFailure(undecodable)).toBe(true);
        if (Exit.isFailure(undecodable)) {
          expect(Schema.isSchemaError(Cause.squash(undecodable.cause))).toBe(true);
        }
        expect(handled).toBe(0);
        const accepted = yield* send(app, "/items", post(token, validJson));
        expect(accepted.status).toBe(200);
        expect(yield* body(accepted, "json")).toEqual({ name: "Ada" });
        expect(handled).toBe(1);
      }),
    );
  });

  it("keeps the credential out of the failure, the response and the logs", async () => {
    const ring = await keys();
    const logs = recorded();
    const Root = application(
      guardedHandler("/me", policy(ring.a), (context) =>
        HttpServerResponse.jsonUnsafe(context.store.get(Principal)),
      ),
    );
    await withHttp(
      Root,
      (app) =>
        Effect.gen(function* () {
          const token = yield* signedBy(ring.other, "RS256", claims(ISSUER_A, "api-a"));
          const [header, payload, signature] = token.split(".") as [string, string, string];
          const exit = yield* Effect.exit(send(app, "/me", bearer(token)));
          expect(Exit.isFailure(exit)).toBe(true);
          if (Exit.isFailure(exit)) {
            const error = Cause.squash(exit.cause) as Error;
            const response = yield* sendHandled(app, "/me", bearer(token));
            const visible = [
              String(error),
              error.message,
              error.stack,
              JSON.stringify(error),
              yield* body(response, "text"),
              JSON.stringify(response.headers),
              JSON.stringify(logs.records),
            ].join("\n");
            for (const secret of [token, header, payload, signature, SUBJECT]) {
              expect(visible).not.toContain(secret);
            }
          }
          expect(logs.records.length).toBeGreaterThan(0);
        }),
      logs.provide,
    );
  });

  it("isolates two policies in one application", async () => {
    const ring = await keys();
    const OtherPrincipal = createToken<Principal>("test/principal-b");
    const handled: string[] = [];
    const sees = (
      context: HttpEventContext,
      own: typeof Principal,
      other: typeof OtherPrincipal,
    ) => {
      expect(context.store.has(other)).toBe(false);
      return context.store.get(own);
    };
    const Root = application(
      guardedHandler("/a", policy(ring.a), (context) => {
        handled.push("a");
        return HttpServerResponse.jsonUnsafe(sees(context, Principal, OtherPrincipal));
      }),
      guardedHandler("/b", policy(ring.b, ISSUER_B, "api-b", OtherPrincipal), (context) => {
        handled.push("b");
        return HttpServerResponse.jsonUnsafe(sees(context, OtherPrincipal, Principal));
      }),
    );
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const tokenA = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        const tokenB = yield* signedBy(ring.b, "RS256", claims(ISSUER_B, "api-b"));
        expect(yield* status(app, "/a", bearer(tokenA))).toBe(200);
        expect(yield* status(app, "/a", bearer(tokenB))).toBe(401);
        expect(yield* status(app, "/b", bearer(tokenB))).toBe(200);
        expect(yield* status(app, "/b", bearer(tokenA))).toBe(401);
        expect(handled).toEqual(["a", "b"]);
      }),
    );
  });

  it("leaves routes without the middleware unchanged", async () => {
    const ring = await keys();
    class Open {
      handle(context: HttpEventContext) {
        return HttpServerResponse.jsonUnsafe({ anonymous: !context.store.has(Principal) });
      }
    }
    Get("/open")(Open);
    const Root = application(Open);
    await withHttp(Root, (app) =>
      Effect.gen(function* () {
        const token = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
        for (const credential of ["", "not-a-token", token]) {
          const response = yield* sendHandled(app, "/open", bearer(credential));
          expect(response.status).toBe(200);
          expect(response.headers["www-authenticate"]).toBeUndefined();
          expect(yield* body(response, "json")).toEqual({ anonymous: true });
        }
      }),
    );
  });

  it("fails explicitly on an invalid trusted policy without dispatching the handler", async () => {
    const ring = await keys();
    const privateJwk = Redacted.value(ring.a.privateKey);
    const symmetric = {
      kty: "oct",
      kid: "signing-1",
      k: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
      alg: "HS256",
    };
    const cases: readonly [string, unknown, string][] = [
      ["private material", [{ ...privateJwk }], privateJwk.d],
      ["symmetric material", [symmetric], symmetric.k],
    ];
    for (const [label, keys, material] of cases) {
      let handled = 0;
      const Root = application(
        guardedHandler(
          "/me",
          // Trusted policy arrives as untyped configuration; the middleware validates it.
          {
            keys,
            issuer: ISSUER_A,
            audience: "api-a",
            principal: Principal,
          } as HttpJwtBearerOptions,
          () => {
            handled++;
            return HttpServerResponse.text("ok");
          },
        ),
      );
      const logs = recorded();
      await withHttp(
        Root,
        (app) =>
          Effect.gen(function* () {
            const token = yield* signedBy(ring.a, "RS256", claims(ISSUER_A, "api-a"));
            for (let attempt = 0; attempt < 2; attempt++) {
              const response = yield* sendHandled(app, "/me", bearer(token));
              expect(response.status, label).toBe(500);
              expect(yield* body(response, "text"), label).toBe("");
            }
            const exit = yield* Effect.exit(send(app, "/me"));
            expect(Exit.isFailure(exit), label).toBe(true);
            if (Exit.isFailure(exit)) {
              const error = Cause.squash(exit.cause);
              expect(error, label).toMatchObject({ _tag: "InvalidJwtBearerPolicyError" });
              const diagnostics = `${String(error)} ${JSON.stringify(error)} ${JSON.stringify(logs.records)}`;
              for (const secret of [material, rsa(ring.a).n, token]) {
                expect(diagnostics, label).not.toContain(secret);
              }
              expect(logs.records.length, label).toBeGreaterThan(0);
            }
            expect(handled, label).toBe(0);
          }),
        logs.provide,
      );
    }
  });
});
