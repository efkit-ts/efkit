import type { RateLimitOptions } from "../types/rate-limit.js";
import { resolveStage } from "./resolve-stage.js";
import { validateQuota } from "./validate-quota.js";

export function validateOptions<C>(options: RateLimitOptions<C>): RateLimitOptions<C> {
  validateQuota(options);
  if (typeof options.namespace !== "string" || !options.namespace.trim()) {
    throw new TypeError("Invalid rate limit namespace");
  }
  resolveStage(options.lifecycle, options.stage);
  return options;
}
