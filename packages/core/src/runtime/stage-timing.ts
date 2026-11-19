import { Cause, Context, Effect, Exit } from "effect";
import type { Clock } from "effect";

export class StageTiming {
  static readonly current = Context.Reference<StageTiming | undefined>("effex/StageTiming", {
    defaultValue: () => undefined,
  });

  #logs: Effect.Effect<void>[] | undefined;

  constructor(
    private readonly clock: Clock.Clock,
    started: Effect.Effect<void>,
  ) {
    this.#logs = [started];
  }

  defer(log: Effect.Effect<void>): Effect.Effect<void> {
    // A fork can finish after the stage that originally supplied this buffer.
    if (!this.#logs) {
      return log;
    }
    this.#logs.push(log);
    return Effect.void;
  }

  finish(outcome: Effect.Effect<void>): Effect.Effect<void> {
    const logs = this.#logs ?? [];
    this.#logs = undefined;
    return Effect.andThen(
      Effect.forEach(logs, (log) => log, { discard: true }),
      outcome,
    );
  }

  measure<A, E, R>(
    phase: string,
    work: () => Effect.Effect<A, E, R>,
    location?: string,
  ): Effect.Effect<A, E, R> {
    return Effect.suspend(() => {
      const start = this.clock.monotonicTimeNanosUnsafe();
      return Effect.onExit(Effect.suspend(work), (exit) => {
        const durationMs = Number(this.clock.monotonicTimeNanosUnsafe() - start) / 1_000_000;
        const outcome = Exit.isSuccess(exit)
          ? "completed"
          : Cause.hasInterruptsOnly(exit.cause)
            ? "interrupted"
            : "failed";
        return this.defer(
          Effect.annotateLogs(Effect.logDebug(`Lifecycle phase ${outcome}`), {
            phase,
            ...(location === undefined ? {} : { location }),
            durationMs,
          }),
        );
      });
    });
  }
}
