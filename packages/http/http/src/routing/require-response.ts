import * as Effect from "effect/Effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

export function requireResponse(result: unknown) {
  return HttpServerResponse.isHttpServerResponse(result)
    ? Effect.succeed(result)
    : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      Effect.fail(new TypeError("HTTP request must return an HttpServerResponse"));
}
