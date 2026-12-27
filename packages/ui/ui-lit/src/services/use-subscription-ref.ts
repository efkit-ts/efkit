import type { HookHost, HookContext } from "@efkit/ui-platform-lit/hooks";
import type { SubscriptionRef } from "effect";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { SubscriptionRefController } from "./subscription-ref-controller.js";

/** Follows a `SubscriptionRef` in a component, subscribing through the page environment. */
export function useSubscriptionRef<A>(ref: SubscriptionRef.SubscriptionRef<A>): A;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined;
export function useSubscriptionRef<A>(
  ref: SubscriptionRef.SubscriptionRef<A> | undefined,
): A | undefined {
  const controller = hookRuntime.controller(
    (host: HookHost, context: HookContext) => new SubscriptionRefController<A>(host, context),
  );
  return controller.configure(ref);
}
