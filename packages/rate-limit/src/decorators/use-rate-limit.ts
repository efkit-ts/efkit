import type { ModuleFactoryArguments, Token } from "@efkit/core";
import { serviceKey, UseLayer } from "@efkit/core";
import type { RateLimitPolicy, RateLimitQuota } from "../types/rate-limit.js";
import { validateQuota } from "../lib/validate-quota.js";

export function UseRateLimit<C, const Deps extends readonly Token[] = readonly []>(
  policy: RateLimitPolicy<C>,
  options:
    | RateLimitQuota<C>
    | {
        readonly inject?: Deps;
        readonly useFactory: (
          ...dependencies: ModuleFactoryArguments<Deps>
        ) => RateLimitQuota<C> | Promise<RateLimitQuota<C>>;
      },
) {
  if (
    !policy ||
    typeof policy !== "object" ||
    typeof policy.token !== "symbol" ||
    typeof policy.id !== "string" ||
    typeof policy.middleware !== "function"
  ) {
    throw new TypeError("Invalid rate limit policy");
  }
  if (!options || typeof options !== "object") {
    throw new TypeError("Invalid rate limit quota");
  }
  if ("useFactory" in options && typeof options.useFactory === "function") {
    const factory = options.useFactory as (
      ...dependencies: never[]
    ) => RateLimitQuota<C> | Promise<RateLimitQuota<C>>;
    return UseLayer({
      token: policy.token,
      async *use() {
        const dependencies: unknown[] = [];
        for (const token of options.inject ?? []) {
          dependencies.push(yield* serviceKey(token));
        }
        return validateQuota(await factory(...(dependencies as never[])));
      },
    });
  }
  const quota = validateQuota(options as RateLimitQuota<C>);
  return UseLayer({ token: policy.token, use: quota });
}
