import { Cause, Clock, Context, Effect, Exit, LogLevel } from "effect";
import { traceTimingEnabled } from "../configuration/trace-timing-enabled.js";
import { StageTiming } from "./stage-timing.js";
import { TimingRecorder } from "./timing-recorder.js";
import { CurrentLifecycle } from "../services/current-lifecycle.js";

export function prepareTiming(
  name: string,
  annotations: Readonly<Record<string, unknown>> = {},
  started?: Effect.Effect<void>,
): <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> {
  const enabled = traceTimingEnabled();
  if (!enabled && !started) {
    return (effect) => effect;
  }
  const completed = Effect.logDebug(`${name} completed`);
  const interrupted = Effect.logDebug(`${name} interrupted`);
  const failed = Effect.logDebug(`${name} failed`);
  return (effect) =>
    Effect.withFiber((fiber) => {
      if (LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug")) {
        return effect;
      }
      const clock = enabled ? fiber.getRef(Clock.Clock) : undefined;
      const parent = clock ? fiber.getRef(StageTiming.current) : undefined;
      const stage = started && clock ? new StageTiming(clock, started) : undefined;
      const run = stage ? Effect.provideService(effect, StageTiming.current, stage) : effect;
      const timed = Effect.suspend(() => {
        const start = clock?.monotonicTimeNanosUnsafe();
        const owner = fiber.getRef(TimingRecorder.current);
        const lifecycle = Context.getOrUndefined(fiber.context, CurrentLifecycle);
        const recorder = owner
          ? TimingRecorder.begin(
              started ? "stage" : "hook",
              started
                ? `${lifecycle?.name ?? ""}:${lifecycle?.stage ?? name}`
                : typeof annotations.hook === "string"
                  ? annotations.hook
                  : name,
              owner,
            )
          : undefined;
        const measured = recorder
          ? Effect.provideService(run, TimingRecorder.current, recorder)
          : run;
        return Effect.onExit(measured, (exit) => {
          const duration =
            clock && start !== undefined
              ? { durationMs: Number(clock.monotonicTimeNanosUnsafe() - start) / 1_000_000 }
              : {};
          if (recorder && duration.durationMs !== undefined) {
            recorder.complete(
              duration.durationMs,
              Exit.isSuccess(exit)
                ? "completed"
                : Cause.hasInterruptsOnly(exit.cause)
                  ? "interrupted"
                  : "failed",
            );
          }
          const log = Exit.isSuccess(exit)
            ? completed
            : Cause.hasInterruptsOnly(exit.cause)
              ? interrupted
              : failed;
          const record = Effect.annotateLogs(log, { ...annotations, ...duration });
          const emit = stage ? stage.finish(record) : record;
          if (!parent) {
            return emit;
          }
          // Nested stages finish in their own span, but must not write inside the parent's timer.
          return parent.defer(stage ? Effect.provideContext(emit, fiber.context) : emit);
        });
      });
      return started && !enabled ? Effect.andThen(started, timed) : timed;
    });
}
