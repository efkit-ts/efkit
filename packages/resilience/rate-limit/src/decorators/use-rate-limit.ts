import type { LazyOptions } from "@efkit/core/extension";
import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { RateLimitPolicy, RateLimitQuota } from "../types/rate-limit.js";
import { validateQuota } from "../lib/validate-quota.js";

const decorator = createDecorator<RateLimitQuota<never>, RateLimitPolicy<never>>({
  name: "UseRateLimit",
  input: "statics-first",
  check: validateQuota,
  decorate: (options, policy) => {
    if (
      !policy ||
      typeof policy !== "object" ||
      typeof policy.token !== "symbol" ||
      typeof policy.id !== "string" ||
      typeof policy.middleware !== "function"
    ) {
      throw new TypeError("Invalid rate limit policy");
    }
    return [
      UseLayer({
        token: policy.token,
        *use() {
          return yield* options;
        },
      }),
    ];
  },
});

/** Provides a policy's quota in the declaring module: `UseRateLimit(policy, quota)`. */
export function UseRateLimit<C>(
  policy: RateLimitPolicy<C>,
  options: LazyOptions<RateLimitQuota<C>>,
) {
  return decorator(policy, options);
}
