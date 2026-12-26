import type { RateLimiter } from "effect/persistence";
import type * as Scope from "effect/Scope";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpMiddleware from "effect/http/HttpMiddleware";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import type { HttpCorsOptions, HttpRateLimitOptions } from "../types/http.js";

function failWithCors(
  error: unknown,
  request: HttpServerRequest.HttpServerRequest,
  cors?: HttpCorsOptions,
) {
  if (!cors) {
    return Effect.fail(error);
  }
  const applyCors = HttpMiddleware.cors(cors);
  if (request.method !== "OPTIONS") {
    return applyCors(Effect.fail(error));
  }
  return Effect.gen(function* () {
    const preflight = yield* applyCors(Effect.succeed(HttpServerResponse.empty()));
    yield* HttpEffect.appendPreResponseHandler((_, response) =>
      Effect.succeed(HttpServerResponse.setHeaders(response, preflight.headers)),
    );
    return yield* Effect.fail(error);
  });
}

export function rateLimit(
  app: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    unknown,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >,
  limiter: RateLimiter.RateLimiter,
  options: HttpRateLimitOptions,
  cors?: HttpCorsOptions,
) {
  const applyCors = cors ? HttpMiddleware.cors(cors) : undefined;
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const peer = Option.getOrUndefined(request.peerAddress);
    if (!peer) {
      return yield* failWithCors(
        new Error("HTTP rate limit requires a peer address"),
        request,
        cors,
      );
    }
    const result = yield* Effect.result(
      Effect.interruptible(
        limiter.consume({
          key: `http:${peer}`,
          limit: options.limit,
          window: options.windowMs,
          onExceeded: "fail",
        }),
      ),
    );
    if (result._tag === "Failure") {
      const error = result.failure;
      if (error.reason._tag !== "RateLimitExceeded") {
        return yield* failWithCors(error, request, cors);
      }
      const retryMs = Duration.toMillis(error.reason.retryAfter);
      const now = yield* Effect.clockWith((clock) =>
        Effect.sync(() => clock.currentTimeMillisUnsafe()),
      );
      const response = HttpServerResponse.empty({
        status: 429,
        headers: {
          "retry-after": String(Math.ceil(retryMs / 1000)),
          "cache-control": "no-store",
          "x-ratelimit-limit": String(error.reason.limit),
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(Math.ceil((now + retryMs) / 1000)),
        },
      });
      if (!applyCors) {
        return response;
      }
      const withCors = yield* applyCors(Effect.succeed(response));
      return request.method === "OPTIONS"
        ? HttpServerResponse.setHeaders(response, withCors.headers)
        : withCors;
    }
    const now = yield* Effect.clockWith((clock) =>
      Effect.sync(() => clock.currentTimeMillisUnsafe()),
    );
    const headers = {
      "x-ratelimit-limit": String(result.success.limit),
      "x-ratelimit-remaining": String(result.success.remaining),
      "x-ratelimit-reset": String(
        Math.ceil((now + Duration.toMillis(result.success.resetAfter)) / 1000),
      ),
    };
    yield* HttpEffect.appendPreResponseHandler((_, response) =>
      Effect.succeed(HttpServerResponse.setHeaders(response, headers)),
    );
    return yield* applyCors ? applyCors(app) : app;
  });
}
