import type { Store } from "@efkit/ui/store";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { StoreController } from "./store-controller.js";

/** A store as a component reads it: its value, rendering the component again when it changes. */
export function useStore<A>(store: Store<A>): A {
  const controller = hookRuntime.controller((host) => new StoreController<A>(host));
  return controller.configure(store);
}
