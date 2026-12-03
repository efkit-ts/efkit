import type { ModuleFactoryArguments, Token } from "@effex/core";
import { UseLayer } from "@effex/core";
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
      ...(options.inject ? { inject: options.inject } : {}),
      useFactory: async (...dependencies: never[]) => validateQuota(await factory(...dependencies)),
    });
  }
  const quota = validateQuota(options as RateLimitQuota<C>);
  return UseLayer({ token: policy.token, useFactory: () => quota });
}
