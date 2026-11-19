import { Cause, Clock, Context, Effect, Exit, LogLevel, References } from "effect";
import { SecureRandom } from "effect/crypto";
import { traceTimingEnabled } from "../configuration/trace-timing-enabled.js";
import { TimingRecorder } from "./timing-recorder.js";
import type { TimingRecord } from "../types/timing.js";

type Status = "completed" | "failed" | "interrupted";

function outcome<A, E>(exit: Exit.Exit<A, E>): Status {
  return Exit.isSuccess(exit)
    ? "completed"
    : Cause.hasInterruptsOnly(exit.cause)
      ? "interrupted"
      : "failed";
}

/** One timed delivery, including work before and after the event bus. */
export class EventTiming {
  private static readonly current = Context.Reference<EventTiming | undefined>(
    "effex/EventTiming",
    {
      defaultValue: () => undefined,
    },
  );
  private readonly eventId = SecureRandom.uuidV4Unsafe();
  private readonly start: bigint;
  private readonly records: Effect.Effect<void>[] = [];
  private readonly recorder: TimingRecorder;

  private constructor(
    private readonly source: string,
    private readonly kind: string,
    private readonly clock: Clock.Clock,
    private readonly parentEventId?: string,
    parentRecorder?: TimingRecorder,
  ) {
    this.recorder = TimingRecorder.begin("event", `${source}:${kind}`, parentRecorder);
    this.start = clock.monotonicTimeNanosUnsafe();
  }

  static open(
    source: string,
    kind: string,
    context: Context.Context<never>,
  ): EventTiming | undefined {
    if (
      !traceTimingEnabled() ||
      LogLevel.isGreaterThan(Context.get(context, References.MinimumLogLevel), "Debug")
    ) {
      return;
    }
    return new EventTiming(
      source,
      kind,
      Context.get(context, Clock.Clock),
      Context.get(context, EventTiming.current)?.eventId,
      Context.get(context, TimingRecorder.current),
    );
  }

  static run<A, E, R>(
    source: string,
    kind: string,
    work: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) =>
      LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug")
        ? work()
        : new EventTiming(
            source,
            kind,
            fiber.getRef(Clock.Clock),
            fiber.getRef(EventTiming.current)?.eventId,
            fiber.getRef(TimingRecorder.current),
          ).run(work),
    );
  }

  /** Begin a bounded operation, retaining correlation but not its enclosing operation's record array. */
  static operation<A, E, R>(
    source: string,
    kind: string,
    work: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) =>
      LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug")
        ? work()
        : new EventTiming(
            source,
            kind,
            fiber.getRef(Clock.Clock),
            fiber.getRef(EventTiming.current)?.eventId,
          ).run(work),
    );
  }

  static ensure<A, E, R>(
    source: string,
    kind: string,
    work: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) =>
      fiber.getRef(EventTiming.current) ? work() : EventTiming.run(source, kind, work),
    );
  }

  /** The transport adapter may already own the record's timer (including acknowledgement). */
  static join<A, E, R>(
    source: string,
    kind: string,
    work: () => Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) => {
      const current = fiber.getRef(EventTiming.current);
      return current?.source === source && current.kind === kind
        ? work()
        : EventTiming.run(source, kind, work);
    });
  }

  static step<A, E, R>(step: string, work: () => Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) => {
      const timing = fiber.getRef(EventTiming.current);
      if (!timing) {
        return work();
      }
      const start = timing.clock.monotonicTimeNanosUnsafe();
      const recorder = TimingRecorder.begin("step", step, fiber.getRef(TimingRecorder.current));
      return Effect.onExit(Effect.suspend(work), (exit) =>
        timing.record(step, start, outcome(exit), recorder),
      ).pipe(Effect.provideService(TimingRecorder.current, recorder));
    });
  }

  static event<A, E, R>(name: string, work: () => Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    if (!traceTimingEnabled()) {
      return Effect.suspend(work);
    }
    return Effect.withFiber((fiber) => {
      const current = fiber.getRef(TimingRecorder.current);
      const timing = fiber.getRef(EventTiming.current);
      if (!current || !timing) {
        return work();
      }
      const recorder = TimingRecorder.begin("event", name, current);
      const start = timing.clock.monotonicTimeNanosUnsafe();
      return Effect.onExit(Effect.suspend(work), (exit) =>
        Effect.sync(() =>
          recorder.complete(
            Number(timing.clock.monotonicTimeNanosUnsafe() - start) / 1e6,
            outcome(exit),
          ),
        ),
      ).pipe(Effect.provideService(TimingRecorder.current, recorder));
    });
  }

  private record(step: string, start: bigint, status: Status, recorder: TimingRecorder) {
    const durationMs = Number(this.clock.monotonicTimeNanosUnsafe() - start) / 1e6;
    recorder.complete(durationMs, status);
    return Effect.annotateLogs(Effect.logDebug(`Event step ${status}`), { step, durationMs });
  }

  sync<A>(name: string, work: () => A): A {
    const start = this.clock.monotonicTimeNanosUnsafe();
    const recorder = TimingRecorder.begin("step", name, this.recorder);
    let status: Status = "failed";
    try {
      const result = work();
      status = "completed";
      return result;
    } finally {
      this.records.push(this.record(name, start, status, recorder));
    }
  }

  run<A, E, R>(work: () => Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
    return Effect.onExit(Effect.suspend(work), (exit) => {
      const durationMs = Number(this.clock.monotonicTimeNanosUnsafe() - this.start) / 1e6;
      this.recorder.complete(durationMs, outcome(exit));
      return Effect.andThen(
        Effect.all(this.records, { discard: true }),
        Effect.annotateLogs(Effect.logDebug(`Event total ${outcome(exit)}`), { durationMs }),
      );
    }).pipe(
      Effect.provideService(EventTiming.current, this),
      Effect.provideService(TimingRecorder.current, this.recorder),
      Effect.annotateLogs({
        eventId: this.eventId,
        source: this.source,
        eventKind: this.kind,
        ...(this.parentEventId ? { parentEventId: this.parentEventId } : {}),
      }),
    );
  }

  /** O(1) access to the current operation's id-indexed records; children expose the tree without rebuilding it. */
  static readonly read: Effect.Effect<readonly TimingRecord[] | undefined> = Effect.map(
    TimingRecorder.current,
    (recorder) => recorder?.records,
  );
}
