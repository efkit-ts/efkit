import { createToken } from "@efkit/core/extension";
import { Middleware, OnStage } from "@efkit/events";
import * as Effect from "effect/Effect";
import * as HttpServerRespondable from "effect/http/HttpServerRespondable";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { HttpEventContext } from "../types/context.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";

const encoder = new TextEncoder();
const SAFE_METHODS = new Set(["GET", "HEAD"]);
const COOKIE_NAME = "efkit_csrf";
const HEADER_NAME = "x-csrf-token";
const tokenPattern = /^[0-9a-f]{64}$/;
const namePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const IssuedCookie = createToken<{ name: string; value: string; secure: boolean }>(
  "http/csrf-cookie",
);

type CryptoRuntime = {
  readonly Mac: typeof import("effect/crypto").Mac;
  readonly SecureRandom: typeof import("effect/crypto").SecureRandom;
  readonly Hex: typeof import("effect/encoding").Hex;
  readonly layer: Layer.Layer<import("effect/crypto").Mac.Mac>;
};

let runtimePromise: Promise<CryptoRuntime> | undefined;
function loadRuntime(): Promise<CryptoRuntime> {
  return Promise.all([import("effect/crypto"), import("effect/encoding")]).then(
    ([crypto, encoding]) => ({
      Mac: crypto.Mac,
      SecureRandom: crypto.SecureRandom,
      Hex: encoding.Hex,
      layer: Layer.provide(crypto.Mac.layerWebCrypto, crypto.SecureRandom.layerWebCrypto),
    }),
  );
}
function runtime(): Promise<CryptoRuntime> {
  return (runtimePromise ??= loadRuntime());
}
let loadedRuntime: CryptoRuntime | undefined;

class CsrfForbiddenError
  extends Schema.TaggedError<CsrfForbiddenError>()("CsrfForbiddenError", { message: Schema.String })
  implements HttpServerRespondable.Respondable
{
  readonly [HttpServerRespondable.symbol] = () =>
    Effect.succeed(HttpServerResponse.empty({ status: 403 }));
}

// Signs with the secret itself as the HMAC key, matching createHmac("sha256", secret).
function sign(rt: CryptoRuntime, secret: string, token: string) {
  return Effect.gen(function* () {
    const mac = yield* rt.Mac.Mac;
    const key = yield* rt.Mac.key(rt.Mac.hmacSha256, encoder.encode(secret));
    return rt.Hex.encode(yield* mac.sign(key, encoder.encode(token)));
  });
}

function safeEqual(rt: CryptoRuntime, a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const left = Result.getOrUndefined(rt.Hex.decode(a));
  const right = Result.getOrUndefined(rt.Hex.decode(b));
  return left !== undefined && right !== undefined && rt.Mac.timingSafeEqual(left, right);
}

export interface HttpCsrfOptions {
  readonly secret?: string;
  readonly cookieName?: string;
  readonly headerName?: string;
  readonly secure?: boolean;
}

function csrfOptions({
  secret,
  cookieName = COOKIE_NAME,
  headerName = HEADER_NAME,
  secure = true,
}: HttpCsrfOptions = {}) {
  if (!namePattern.test(cookieName) || !namePattern.test(headerName)) {
    throw new TypeError("CSRF cookie and header names must be nonempty HTTP tokens");
  }
  if (secret === "") {
    throw new TypeError("CSRF signing secret must not be empty");
  }
  return { secret, cookieName, headerName: headerName.toLowerCase(), secure };
}

function readToken(rt: CryptoRuntime, cookie: string | undefined, secret: string | undefined) {
  if (cookie === undefined) {
    return Effect.succeed(undefined);
  }
  if (secret === undefined) {
    return Effect.succeed(tokenPattern.test(cookie) ? cookie : undefined);
  }
  const [token, signature, extra] = cookie.split(".");
  const wellFormed =
    token !== undefined &&
    signature !== undefined &&
    extra === undefined &&
    tokenPattern.test(token) &&
    tokenPattern.test(signature);
  if (!wellFormed) {
    return Effect.succeed(undefined);
  }
  return Effect.map(sign(rt, secret, token), (expected) =>
    safeEqual(rt, expected, signature) ? token : undefined,
  );
}

function accepted(
  rt: CryptoRuntime,
  cookieToken: string | undefined,
  headerToken: string | undefined,
) {
  return Effect.suspend(() => {
    const ok =
      cookieToken !== undefined &&
      headerToken !== undefined &&
      safeEqual(rt, cookieToken, headerToken);
    return ok ? Effect.void : Effect.fail(new CsrfForbiddenError({ message: "Forbidden" }));
  });
}

function withRuntime<A, E, R>(
  build: (rt: CryptoRuntime) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  if (loadedRuntime !== undefined) {
    return Effect.provide(build(loadedRuntime), loadedRuntime.layer);
  }
  return Effect.flatMap(Effect.promise(runtime), (rt) => {
    loadedRuntime = rt;
    return Effect.provide(build(rt), rt.layer);
  });
}

@Middleware()
export class HttpCsrfMiddleware {
  @OnStage(HttpRequestLifecycle, "guard")
  verify(context: HttpEventContext, options?: HttpCsrfOptions) {
    const request = context.request;
    if (SAFE_METHODS.has(request.method)) {
      return;
    }
    const { cookieName, headerName, secret } = csrfOptions(options);
    return withRuntime((rt) =>
      Effect.flatMap(readToken(rt, request.cookies[cookieName], secret), (cookieToken) =>
        accepted(rt, cookieToken, request.headers[headerName]),
      ),
    );
  }

  @OnStage(HttpRequestLifecycle, "request")
  issue(context: HttpEventContext, options?: HttpCsrfOptions) {
    const request = context.request;
    if (!SAFE_METHODS.has(request.method)) {
      return;
    }
    const { cookieName, secret, secure } = csrfOptions(options);
    return withRuntime((rt) =>
      Effect.flatMap(readToken(rt, request.cookies[cookieName], secret), (current) =>
        current !== undefined
          ? Effect.void
          : Effect.map(issueToken(rt, secret), (value) => {
              context.store.set(IssuedCookie, { name: cookieName, value, secure });
            }),
      ),
    );
  }

  @OnStage(HttpRequestLifecycle, "response")
  attach(context: HttpEventContext) {
    if (
      !context.store.has(IssuedCookie) ||
      !HttpServerResponse.isHttpServerResponse(context.result)
    ) {
      return;
    }
    const { name, value, secure } = context.store.get(IssuedCookie);
    const response = HttpServerResponse.setHeader(context.result, "cache-control", "no-store");
    context.result = HttpServerResponse.setCookieUnsafe(response, name, value, {
      path: "/",
      sameSite: "lax",
      secure,
    });
  }
}

function issueToken(rt: CryptoRuntime, secret: string | undefined) {
  const token = rt.Hex.encode(rt.SecureRandom.randomBytesUnsafe(32));
  return secret === undefined
    ? Effect.succeed(token)
    : Effect.map(sign(rt, secret, token), (signature) => `${token}.${signature}`);
}
