import type { EventLifecycle } from "@efkit/events";
import { createToken, methodDependency } from "@efkit/core/extension";
import type { RateLimitPolicy, RateLimitQuota } from "../types/rate-limit.js";
import { resolveStage } from "../lib/resolve-stage.js";
import { limitMiddleware } from "../middleware/limit-middleware.js";

export function rateLimitPolicy<C>(
  description: string,
  lifecycle: EventLifecycle,
  options: { readonly stage?: string } = {},
): RateLimitPolicy<C> {
  if (typeof description !== "string" || !description.trim()) {
    throw new TypeError("Invalid rate limit description");
  }
  const stage = resolveStage(lifecycle, options.stage);
  const token = createToken<RateLimitQuota<C>>(description);
  const middleware = limitMiddleware<C>(
    `RateLimit(${description})`,
    lifecycle,
    stage,
    (receiver) => ({
      namespace: description,
      quota: quota(receiver),
    }),
  );
  const quota: (receiver: object) => RateLimitQuota<C> = methodDependency(
    Object.getOwnPropertyDescriptor(middleware.prototype, "limit")!.value,
    token,
  );
  return Object.freeze({ token, id: `rate-limit:${description}`, middleware });
}
