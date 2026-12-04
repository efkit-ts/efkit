import type { InjectionToken, ServiceClass } from "@efkit/core";
import type { EventLifecycle } from "@efkit/events";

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

export interface RateLimitPolicy<C> {
  readonly token: InjectionToken<RateLimitQuota<C>>;
  readonly id: string;
  readonly middleware: ServiceClass<object>;
}
