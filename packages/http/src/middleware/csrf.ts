import { createToken } from "@effex/core/extension";
import { Middleware, OnStage } from "@effex/events";
import { Effect, Schema } from "effect";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { HttpEventContext } from "../types/context.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";

const SAFE_METHODS = new Set(["GET", "HEAD"]);
const COOKIE_NAME = "effex_csrf";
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

function sign(secret: string, token: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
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

function readToken(cookie: string | undefined, secret: string | undefined): string | undefined {
  if (cookie === undefined) {
    return undefined;
  }
  if (secret === undefined) {
    return tokenPattern.test(cookie) ? cookie : undefined;
  }
  const [token, signature, extra] = cookie.split(".");
  return token !== undefined &&
    signature !== undefined &&
    extra === undefined &&
    tokenPattern.test(token) &&
    tokenPattern.test(signature) &&
    safeEqual(sign(secret, token), signature)
    ? token
    : undefined;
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
    const cookieToken = readToken(request.cookies[cookieName], secret);
    const headerToken = request.headers[headerName];
    if (
      cookieToken === undefined ||
      headerToken === undefined ||
      !safeEqual(cookieToken, headerToken)
    ) {
      return Effect.fail(new CsrfForbiddenError({ message: "Forbidden" }));
    }
  }

  @OnStage(HttpRequestLifecycle, "request")
  issue(context: HttpEventContext, options?: HttpCsrfOptions) {
    const request = context.request;
    if (!SAFE_METHODS.has(request.method)) {
      return;
    }
    const { cookieName, secret, secure } = csrfOptions(options);
    if (readToken(request.cookies[cookieName], secret) !== undefined) {
      return;
    }
    const token = randomBytes(32).toString("hex");
    const value = secret === undefined ? token : `${token}.${sign(secret, token)}`;
    context.store.set(IssuedCookie, { name: cookieName, value, secure });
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
