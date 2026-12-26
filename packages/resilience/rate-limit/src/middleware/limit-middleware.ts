import type { EventLifecycle } from "@efkit/events";
import { methodDependency } from "@efkit/core/extension";
import { EventPriority, Middleware, OnStage } from "@efkit/events";
import * as Effect from "effect/Effect";
import { RateLimiter } from "effect/persistence";
import type { RateLimitQuota } from "../types/rate-limit.js";
import { consume } from "../lib/consume.js";

export function limitMiddleware<C>(
  name: string,
  lifecycle: EventLifecycle,
  stage: string,
  read: (receiver: object) => { readonly namespace: string; readonly quota: RateLimitQuota<C> },
) {
  @Middleware()
  class LimitMiddleware {
    @OnStage(lifecycle, stage, { priority: EventPriority.FIRST })
    limit(context: C) {
      const { namespace, quota } = read(this);
      return consume(namespace, quota, context).pipe(
        Effect.provideService(RateLimiter.RateLimiter, limiter(this)),
      );
    }
  }
  Object.defineProperty(LimitMiddleware, "name", { value: name });
  const limiter = methodDependency(
    Object.getOwnPropertyDescriptor(LimitMiddleware.prototype, "limit")!.value,
    RateLimiter.RateLimiter,
  );
  return LimitMiddleware;
}
