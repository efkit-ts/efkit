import { Context, Effect, Exit, Fiber } from "effect";
import { HttpEffect, HttpServerError, HttpServerRequest } from "effect/http";
import { Exchange } from "./exchange.js";
import { writeResponse } from "./write-response.js";
import { recoverResponse } from "./recover-response.js";
import type { ResponseErrorHandler } from "./recover-response.js";
import type { Scope } from "effect";
import type { HttpMiddleware, HttpServerResponse } from "effect/http";
import type { HttpRequest, HttpResponse, us_socket_context_t } from "uWebSockets.js";

export function makeHandler(
  httpEffect: Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    unknown,
    HttpServerRequest.HttpServerRequest | Scope.Scope
  >,
  middleware:
    | (HttpMiddleware.HttpMiddleware & { readonly onResponseError?: ResponseErrorHandler })
    | undefined,
  protocol: "http" | "https",
): Effect.Effect<
  (response: HttpResponse, request: HttpRequest, context?: us_socket_context_t) => void,
  never,
  Scope.Scope
> {
  return Effect.gen(function* () {
    const services = yield* Effect.context<never>();
    // Keep nested request and event overlays on one captured server context.
    const context = Context.makeUnsafe(services.mapUnsafe, { maxDepth: 24 });
    const active = new Set<Fiber.Fiber<void, never>>();
    const exchanges = new WeakMap<HttpServerRequest.HttpServerRequest, Exchange>();
    const report = middleware?.onResponseError;
    const handled = HttpEffect.toHandled(
      httpEffect,
      (request, response) => {
        const exchange = exchanges.get(request);
        return exchange
          ? Effect.catchCause(writeResponse(exchange, response), (cause) =>
              recoverResponse(exchange, cause, "write", report),
            )
          : Effect.die(new Error("Missing native HTTP exchange"));
      },
      middleware,
    );
    yield* Effect.addFinalizer(() => Fiber.interruptAll(active));
    return (response, request, socketContext) => {
      const exchange = new Exchange(response, request, protocol, socketContext);
      exchanges.set(exchange.request, exchange);
      // When middleware is installed, toHandled has already consumed rendered
      // request failures. Its request scope closes *after* that middleware.
      const requestEffect = Effect.onExit(handled, (exit) => {
        const finish = Effect.sync(() => exchange.finish());
        // Without middleware, a failed pre-response hook can leave toHandled
        // without ever calling the writer.
        return Exit.isFailure(exit) && !middleware && !exchange.started && !exchange.closed
          ? recoverResponse(exchange, exit.cause, "write").pipe(Effect.ensuring(finish))
          : finish;
      });
      const work = report
        ? Effect.catchCause(requestEffect, (cause) =>
            recoverResponse(exchange, cause, "cleanup", report),
          ).pipe(Effect.asVoid)
        : requestEffect;
      const fiber = Effect.runForkWith(
        Context.add(context, HttpServerRequest.HttpServerRequest, exchange.request),
      )(work);
      if (fiber.pollUnsafe() !== undefined) {
        return;
      }
      active.add(fiber);
      fiber.addObserver(() => active.delete(fiber));
      exchange.onAbort(() =>
        fiber.interruptUnsafe(undefined, HttpServerError.ClientAbort.annotation),
      );
    };
  });
}
