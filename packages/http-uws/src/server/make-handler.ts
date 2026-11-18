import { Context, Effect, Fiber } from "effect";
import { HttpEffect, HttpServerError, HttpServerRequest } from "effect/http";
import { Exchange } from "./exchange.js";
import { writeResponse } from "./write-response.js";
import type { Scope } from "effect";
import type { HttpMiddleware, HttpServerResponse } from "effect/http";
import type { HttpRequest, HttpResponse, us_socket_context_t } from "uWebSockets.js";

export function makeHandler(
  httpEffect: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    unknown,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >,
  middleware: HttpMiddleware.HttpMiddleware | undefined,
  protocol: "http" | "https",
): Effect.Effect<
  (response: HttpResponse, request: HttpRequest, context?: us_socket_context_t) => void,
  never,
  Scope.Scope
> {
  return Effect.gen(function* () {
    const context = yield* Effect.context<never>();
    const active = new Set<Fiber.Fiber<void, never>>();
    const exchanges = new WeakMap<object, Exchange>();
    const handled = HttpEffect.toHandled(
      httpEffect,
      (request, response) => {
        const exchange = exchanges.get(request.source);
        return exchange
          ? writeResponse(exchange, response)
          : Effect.die(new Error("Missing native HTTP exchange"));
      },
      middleware,
    );
    yield* Effect.addFinalizer(() => Fiber.interruptAll(active));
    return (response, request, socketContext) => {
      const exchange = new Exchange(response, request, protocol, socketContext);
      exchanges.set(exchange.request.source, exchange);
      const fiber = Effect.runForkWith(
        Context.add(context, HttpServerRequest.HttpServerRequest, exchange.request),
      )(handled.pipe(Effect.ensuring(Effect.sync(() => exchange.finish()))));
      active.add(fiber);
      fiber.addObserver(() => active.delete(fiber));
      exchange.onAbort(() =>
        fiber.interruptUnsafe(undefined, HttpServerError.ClientAbort.annotation),
      );
    };
  });
}
