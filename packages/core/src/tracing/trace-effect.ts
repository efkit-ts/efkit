import { Cause, Effect, Exit, Result } from "effect";

export function traceEffect<A, E, R>(
  effect: Effect.Effect<A, E, R>,
  name: string,
): Effect.Effect<A, E, R> {
  return Effect.uninterruptibleMask((restore) => {
    let outcome: Exit.Exit<A, E> | undefined;
    // Tracers receive span exits, so retain the real outcome outside the span.
    const span = Effect.flatMap(Effect.exit(restore(effect)), (exit) => {
      outcome = exit;
      return Exit.isFailure(exit) ? Effect.fail("Effex operation failed") : Effect.void;
    }).pipe(Effect.withSpan(name));
    return Effect.flatMap(Effect.exit(span), (spanExit) => {
      if (Exit.isFailure(spanExit)) {
        const defect = Cause.findDefect(spanExit.cause);
        if (Result.isSuccess(defect)) {
          return Effect.die(defect.success);
        }
        if (!outcome || Exit.isSuccess(outcome)) {
          return Effect.die(Cause.squash(spanExit.cause));
        }
      }
      if (!outcome) {
        return Effect.die(new Error("Traced operation did not run"));
      }
      return outcome;
    });
  });
}
