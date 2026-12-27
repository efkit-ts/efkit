import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as ErrorReporter from "effect/ErrorReporter";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import type { Exchange } from "./exchange.js";
import { writeResponse } from "./write-response.js";

export type ResponseErrorHandler = (
  request: HttpServerRequest.HttpServerRequest,
  cause: Cause.Cause<unknown>,
  step: "write" | "cleanup",
) => Effect.Effect<unknown, unknown>;

const serverError = HttpServerResponse.empty({ status: 500 });

export const recoverResponse = Effect.fnUntraced(function* (
  exchange: Exchange,
  cause: Cause.Cause<unknown>,
  step: "write" | "cleanup",
  handler?: ResponseErrorHandler,
) {
  if (
    Cause.hasInterruptsOnly(cause) ||
    exchange.upgraded ||
    (step === "write" && exchange.aborted)
  ) {
    return;
  }
  const result = handler
    ? yield* Effect.catchCause(
        Effect.suspend(() => handler(exchange.request, cause, step)),
        (combined) => ErrorReporter.report(combined),
      )
    : yield* ErrorReporter.report(cause);
  if (step === "cleanup" || exchange.started || exchange.closed) {
    return;
  }
  const response = HttpServerResponse.isHttpServerResponse(result) ? result : serverError;
  return yield* writeResponse(exchange, response).pipe(
    Effect.as(response),
    Effect.catchCause((failure) =>
      Effect.gen(function* () {
        yield* ErrorReporter.report(failure);
        if (response !== serverError && !exchange.started && !exchange.closed) {
          yield* writeResponse(exchange, serverError).pipe(Effect.catchCause(ErrorReporter.report));
          return serverError;
        }
      }),
    ),
  );
});
