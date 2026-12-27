import type { Store } from "@efkit/ui/store";
import { defineProperty } from "@efkit/ui-platform-lit/controllers";
import { StoreController } from "./store-controller.js";

/** A property decorator that exposes a store's value and re-renders when it changes. */
export function useStore<A>(store: Store<A>) {
  return (_value: undefined, context: ClassFieldDecoratorContext): void => {
    defineProperty(context, (host) => {
      const controller = new StoreController(host, store);
      return () => controller.value;
    });
  };
}
