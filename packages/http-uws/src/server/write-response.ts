import { Effect, Stream } from "effect";
import { HttpServerError, HttpServerResponse } from "effect/http";
import type { Exchange } from "./exchange.js";

export function writeResponse(
  exchange: Exchange,
  response: HttpServerResponse.HttpServerResponse,
): Effect.Effect<void | HttpServerResponse.HttpServerResponse, HttpServerError.HttpServerError> {
  const error = (cause: unknown) =>
    new HttpServerError.HttpServerError({
      reason: new HttpServerError.ResponseError({ request: exchange.request, response, cause }),
    });
  return Effect.gen(function* () {
    if (exchange.upgraded && response.status >= 400) {
      exchange.failWebSocket();
    }
    if (exchange.closed) {
      return exchange.upgraded ? HttpServerResponse.empty({ status: 101 }) : undefined;
    }
    const context = yield* Effect.context<never>();
    const withoutBody = HttpServerResponse.omitsBody(response, exchange.request.method === "HEAD");
    const buffered = response.body._tag === "Uint8Array" ? response.body.body : undefined;
    const web = yield* Effect.try({
      try: () =>
        HttpServerResponse.toWeb(response, {
          context,
          withoutBody: withoutBody || buffered !== undefined,
          signal: exchange.controller.signal,
        }),
      catch: error,
    });
    const total = yield* Effect.try({ try: () => exchange.writeHead(web), catch: error });
    if (buffered !== undefined && !withoutBody) {
      yield* Effect.mapError(exchange.write(buffered, total), error).pipe(Effect.interruptible);
      yield* Effect.try({ try: () => exchange.end(total), catch: error });
      return;
    }
    if (web.body === null) {
      const length =
        web.status === 204 || web.status === 304 || exchange.request.method === "HEAD"
          ? total
          : (total ?? 0);
      yield* Effect.try({ try: () => exchange.end(length, true), catch: error });
      return;
    }
    const body = web.body;
    yield* Stream.runForEach(
      Stream.fromReadableStream({ evaluate: () => body, onError: error }),
      (chunk) => Effect.mapError(exchange.write(chunk, total), error),
    ).pipe(Effect.interruptible);
    yield* Effect.try({ try: () => exchange.end(total), catch: error });
  }).pipe(
    Effect.onError(() =>
      Effect.sync(() => {
        if (exchange.started) {
          exchange.finish();
        }
      }),
    ),
  );
}
