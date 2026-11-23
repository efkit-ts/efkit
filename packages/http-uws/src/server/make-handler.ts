import { Context, Effect, ErrorReporter, Exit, Fiber } from "effect";
import { HttpEffect, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import { causeResponse } from "effect/http/HttpServerError";
import { Exchange } from "./exchange.js";
import { writeResponse } from "./write-response.js";
import { recoverResponse } from "./recover-response.js";
import type { NativeRunner } from "./native-runner.js";
import type { ResponseErrorHandler } from "./recover-response.js";
import type { HttpMiddleware } from "effect/http";
import type { Scope } from "effect";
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
  {
    readonly handle: (
      response: HttpResponse,
      request: HttpRequest,
      context?: us_socket_context_t,
    ) => void;
    readonly native: NativeRunner;
  },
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
    const write = (
      request: HttpServerRequest.HttpServerRequest,
      response: HttpServerResponse.HttpServerResponse,
    ) => {
      const exchange = exchanges.get(request);
      return exchange
        ? Effect.catchCause(writeResponse(exchange, response), (cause) =>
            recoverResponse(exchange, cause, "write", report),
          )
        : Effect.die(new Error("Missing native HTTP exchange"));
    };
    const handled = HttpEffect.toHandled(httpEffect, write, middleware);
    yield* Effect.addFinalizer(() => Fiber.interruptAll(active));
    const runExchange = (
      exchange: Exchange,
      work: Effect.Effect<void, never, HttpServerRequest.HttpServerRequest | Scope.Scope>,
    ) => {
      exchanges.set(exchange.request, exchange);
      // One processing scope per exchange: finalizers run before the finish
      // bookkeeping below. toHandled's internal request scope is unaffected.
      const scoped = Effect.scoped(work);
      // When middleware is installed, toHandled has already consumed rendered
      // request failures. Its request scope closes *after* that middleware.
      const requestEffect = Effect.onExit(scoped, (exit) => {
        const finish = Effect.sync(() => exchange.finish());
        // Without middleware, a failed pre-response hook can leave toHandled
        // without ever calling the writer.
        return Exit.isFailure(exit) && !middleware && !exchange.started && !exchange.closed
          ? recoverResponse(exchange, exit.cause, "write").pipe(Effect.ensuring(finish))
          : finish;
      });
      const guarded = report
        ? Effect.catchCause(requestEffect, (cause) =>
            recoverResponse(exchange, cause, "cleanup", report),
          ).pipe(Effect.asVoid)
        : requestEffect;
      const fiber = Effect.runForkWith(
        Context.add(context, HttpServerRequest.HttpServerRequest, exchange.request),
      )(guarded);
      if (fiber.pollUnsafe() !== undefined) {
        return;
      }
      active.add(fiber);
      fiber.addObserver(() => active.delete(fiber));
      exchange.onAbort(() =>
        fiber.interruptUnsafe(undefined, HttpServerError.ClientAbort.annotation),
      );
    };
    return {
      handle: (response, request, socketContext) => {
        const exchange = new Exchange(response, request, protocol, socketContext);
        runExchange(exchange, handled);
      },
      // Native routes write through the same exchange writer as the composed
      // router (including its write-failure recovery) and render failures
      // with the platform's cause-to-response mapping, mirroring toHandled.
      // The app-level error reporting already ran inside the wrapped work.
      native: (work, exchange) =>
        runExchange(
          exchange,
          Effect.flatMap(
            Effect.catchCause(work, (cause) =>
              Effect.flatMap(
                Effect.sync(() => console.error("NATIVE CAUSE:", String(cause).slice(0, 300))),
                () =>
                  Effect.flatMap(causeResponse(cause), ([response, remaining]) =>
                    Effect.as(
                      Effect.all(
                        [
                          Effect.asVoid(write(exchange.request, response)),
                          Effect.asVoid(
                            remaining.reasons.length === 0
                              ? Effect.void
                              : Effect.catchCause(
                                  ErrorReporter.report(remaining),
                                  () => Effect.void,
                                ),
                          ),
                        ],
                        { discard: true },
                      ),
                      response,
                    ),
                  ),
              ),
            ),
            (response) => Effect.asVoid(write(exchange.request, response)),
          ),
        ),
    };
  });
}
