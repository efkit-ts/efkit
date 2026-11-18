import { Clock, Effect, Exit, References } from "effect";

export function traceEffect<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  name: string,
): Effect.Effect<A, E, R> {
  const makeSpan = Effect.makeSpan(name);
  return Effect.uninterruptibleMask((restore) =>
    Effect.flatMap(makeSpan, (span) =>
      Effect.withFiber((fiber) => {
        const clock = fiber.getRef(Clock.Clock);
        const timing = fiber.getRef(References.TracerTimingEnabled);
        return Effect.flatMap(
          Effect.exit(restore(Effect.withParentSpan(effect, span, { captureStackTrace: false }))),
          (outcome) => {
            // End the span with a redacted exit without replaying the operation.
            span.end(
              timing ? clock.currentTimeNanosUnsafe() : 0n,
              Exit.isFailure(outcome) ? Exit.fail("Effex operation failed") : Exit.void,
            );
            return outcome;
          },
        );
      }),
    ),
  );
}
