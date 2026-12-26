import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { RateLimiter } from "effect/persistence";
import type { RateLimitQuota } from "../types/rate-limit.js";
import { bucketKey } from "./bucket-key.js";

export const consume = Effect.fnUntraced(function* <C>(
  namespace: string,
  quota: RateLimitQuota<C>,
  context: C,
): Effect.fn.Return<void, RateLimiter.RateLimiterError | TypeError, RateLimiter.RateLimiter> {
  // The contract keeps the original `TypeError`; nothing wraps it.
  // @effect-diagnostics-next-line globalErrorInEffectCatch:off
  const key = yield* Effect.try({
    try: () => {
      const value = quota.key(context);
      if (typeof value !== "string" || value.length === 0) {
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        throw new TypeError("Rate limit key must be a non-empty string");
      }
      return value;
    },
    catch: (error) =>
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      error instanceof TypeError ? error : new TypeError("Rate limit key failed", { cause: error }),
  });
  const limiter = yield* RateLimiter.RateLimiter;
  yield* limiter.consume({
    key: bucketKey(namespace, key),
    limit: quota.limit,
    window: Duration.millis(quota.windowMs),
    onExceeded: "fail",
  });
});
