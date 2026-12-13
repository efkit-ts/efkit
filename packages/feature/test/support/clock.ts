import { Clock, Effect } from "effect";

/** A clock the test sets by hand; sleeping and the monotonic time stay live. */
export function manualClock(start = 1_000_000) {
  const live = Clock.Clock.defaultValue();
  let now = start;
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: () => live.currentTimeNanosUnsafe(),
    currentTimeNanos: live.currentTimeNanos,
    monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: live.monotonicTimeNanos,
    sleep: (duration) => live.sleep(duration),
  };
  return {
    clock,
    advance(millis: number) {
      now += millis;
    },
  };
}
