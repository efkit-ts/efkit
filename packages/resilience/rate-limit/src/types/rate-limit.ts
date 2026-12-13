import type { InjectionToken, ServiceClass } from "@efkit/core";
import type { EventLifecycle } from "@efkit/events";

/** @typeParam C - The event context passed to the quota key function. */
export interface RateLimitQuota<C> {
  readonly limit: number;
  readonly windowMs: number;
  readonly key: (context: C) => string;
}

export type RateLimitOptions<C> = RateLimitQuota<C> & {
  readonly namespace: string;
  readonly lifecycle: EventLifecycle;
  readonly stage?: string;
};

/** @typeParam C - The event context the registered quota uses to select a key. */
export interface RateLimitPolicy<C> {
  readonly token: InjectionToken<RateLimitQuota<C>>;
  readonly id: string;
  readonly middleware: ServiceClass<object>;
}
