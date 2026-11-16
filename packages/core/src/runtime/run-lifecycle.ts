import { Cause, Context, Effect, Exit } from "effect";
import { CurrentLifecycle } from "../services/current-lifecycle.js";
import { traceEffect } from "../tracing/trace-effect.js";

export function runLifecycle<A, E, R>(
  name: string,
  stage: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, CurrentLifecycle>> {
  const info = { name, stage };
  return traceEffect(
    Effect.andThen(Effect.logDebug("Lifecycle started"), effect).pipe(
      Effect.onExit((exit) =>
        Effect.logDebug(
          Exit.isSuccess(exit)
            ? "Lifecycle completed"
            : Cause.hasInterruptsOnly(exit.cause)
              ? "Lifecycle interrupted"
              : "Lifecycle failed",
        ),
      ),
    ),
    "effex.lifecycle.stage",
  ).pipe(
    Effect.catchCause((cause) =>
      Effect.failCause(Cause.annotate(cause, Context.make(CurrentLifecycle, info))),
    ),
    Effect.provideService(CurrentLifecycle, info),
    Effect.annotateLogs({ lifecycle: name, stage }),
  );
}
