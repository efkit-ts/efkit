import type { SubscriptionRef } from "effect";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { SubscriptionRefController } from "./subscription-ref-controller.js";

/** A property decorator that exposes a `SubscriptionRef`'s current value. */
export function useSubscriptionRef<A>(ref: SubscriptionRef.SubscriptionRef<A> | undefined) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new SubscriptionRefController<A>(host, ref);
      return () => controller.value;
    });
  };
}
