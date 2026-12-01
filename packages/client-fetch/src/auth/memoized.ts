import { Clock, Deferred, Effect } from "effect";
import type { Memo } from "../types/auth.js";

/**
 * Returns the cached value, or loads it. Concurrent callers share one load, and a failed or
 * interrupted load is not cached.
 */
export function memoized<A>(
  memo: Memo<A>,
  load: Effect.Effect<{ readonly value: A; readonly ttlMs: number }, unknown>,
): Effect.Effect<A, unknown> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) => {
    if (memo.value && memo.value.expiresAt > now) {
      return Effect.succeed(memo.value.value);
    }
    if (memo.inflight) {
      return Deferred.await(memo.inflight);
    }
    const inflight = Deferred.makeUnsafe<A, unknown>();
    memo.inflight = inflight;
    return Effect.onExit(
      Effect.map(load, ({ value, ttlMs }) => {
        memo.value = { value, expiresAt: now + ttlMs };
        return value;
      }),
      (exit) =>
        Effect.suspend(() => {
          memo.inflight = undefined;
          return Deferred.done(inflight, exit);
        }),
    );
  });
}
