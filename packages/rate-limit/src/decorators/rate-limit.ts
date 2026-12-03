import { UseMiddleware } from "@effex/events";
import type { RateLimitOptions, RateLimitPolicy } from "../types/rate-limit.js";
import { resolveStage } from "../lib/resolve-stage.js";
import { validateOptions } from "../lib/validate-options.js";
import { limitMiddleware } from "../middleware/limit-middleware.js";

export function RateLimit<C>(source: RateLimitPolicy<C> | RateLimitOptions<C>) {
  if (!source || typeof source !== "object") {
    throw new TypeError("Invalid rate limit source");
  }
  if ("token" in source && "id" in source && "middleware" in source) {
    if (
      typeof source.token !== "symbol" ||
      typeof source.id !== "string" ||
      !source.id.trim() ||
      typeof source.middleware !== "function"
    ) {
      throw new TypeError("Invalid rate limit policy");
    }
    return UseMiddleware(source.middleware, undefined, { id: source.id });
  }
  const options = validateOptions(source as RateLimitOptions<C>);
  const middleware = limitMiddleware(
    `RateLimit(${options.namespace})`,
    options.lifecycle,
    resolveStage(options.lifecycle, options.stage),
    () => ({ namespace: options.namespace, quota: options }),
  );
  return UseMiddleware(middleware, undefined, { id: `rate-limit:${options.namespace}` });
}
