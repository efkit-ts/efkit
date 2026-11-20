import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";

export function requireResponse(result: unknown) {
  return HttpServerResponse.isHttpServerResponse(result)
    ? Effect.succeed(result)
    : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      Effect.fail(new TypeError("HTTP request must return an HttpServerResponse"));
}
