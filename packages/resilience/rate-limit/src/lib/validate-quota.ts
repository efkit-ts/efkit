import type { RateLimitQuota } from "../types/rate-limit.js";

export function validateQuota<C>(quota: RateLimitQuota<C>): RateLimitQuota<C> {
  if (
    !quota ||
    !Number.isSafeInteger(quota.limit) ||
    quota.limit <= 0 ||
    !Number.isFinite(quota.windowMs) ||
    quota.windowMs < 1 ||
    typeof quota.key !== "function"
  ) {
    throw new TypeError("Invalid rate limit quota");
  }
  return quota;
}
