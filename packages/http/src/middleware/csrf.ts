import { createToken } from "@efkit/core/extension";
import { Middleware, OnStage } from "@efkit/events";
import { Effect, Layer, Result, Schema } from "effect";
import { Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";
import type { HttpEventContext } from "../types/context.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";

const crypto = Layer.provide(Mac.layerWebCrypto, SecureRandom.layerWebCrypto);
const encoder = new TextEncoder();
const SAFE_METHODS = new Set(["GET", "HEAD"]);
const COOKIE_NAME = "efkit_csrf";
const HEADER_NAME = "x-csrf-token";
const tokenPattern = /^[0-9a-f]{64}$/;
const namePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const IssuedCookie = createToken<{ name: string; value: string; secure: boolean }>(
  "http/csrf-cookie",
);

class CsrfForbiddenError
  extends Schema.TaggedError<CsrfForbiddenError>()("CsrfForbiddenError", { message: Schema.String })
  implements HttpServerRespondable.Respondable
{
  readonly [HttpServerRespondable.symbol] = () =>
    Effect.succeed(HttpServerResponse.empty({ status: 403 }));
}

// Signs with the secret itself as the HMAC key, matching createHmac("sha256", secret).
function sign(secret: string, token: string) {
  return Effect.gen(function* () {
    const mac = yield* Mac.Mac;
    const key = yield* Mac.key(Mac.hmacSha256, encoder.encode(secret));
    return Hex.encode(yield* mac.sign(key, encoder.encode(token)));
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const left = Result.getOrUndefined(Hex.decode(a));
  const right = Result.getOrUndefined(Hex.decode(b));
  return left !== undefined && right !== undefined && Mac.timingSafeEqual(left, right);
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

function readToken(cookie: string | undefined, secret: string | undefined) {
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
  return Effect.map(sign(secret, token), (expected) =>
    safeEqual(expected, signature) ? token : undefined,
  );
}

function accepted(cookieToken: string | undefined, headerToken: string | undefined) {
  return Effect.suspend(() => {
    const ok =
      cookieToken !== undefined && headerToken !== undefined && safeEqual(cookieToken, headerToken);
    return ok ? Effect.void : Effect.fail(new CsrfForbiddenError({ message: "Forbidden" }));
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
    return Effect.flatMap(readToken(request.cookies[cookieName], secret), (cookieToken) =>
      accepted(cookieToken, request.headers[headerName]),
    ).pipe(Effect.provide(crypto));
  }

  @OnStage(HttpRequestLifecycle, "request")
  issue(context: HttpEventContext, options?: HttpCsrfOptions) {
    const request = context.request;
    if (!SAFE_METHODS.has(request.method)) {
      return;
    }
    const { cookieName, secret, secure } = csrfOptions(options);
    return Effect.flatMap(readToken(request.cookies[cookieName], secret), (current) =>
      current !== undefined
        ? Effect.void
        : Effect.map(issueToken(secret), (value) => {
            context.store.set(IssuedCookie, { name: cookieName, value, secure });
          }),
    ).pipe(Effect.provide(crypto));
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

function issueToken(secret: string | undefined) {
  const token = Hex.encode(SecureRandom.randomBytesUnsafe(32));
  return secret === undefined
    ? Effect.succeed(token)
    : Effect.map(sign(secret, token), (signature) => `${token}.${signature}`);
}
