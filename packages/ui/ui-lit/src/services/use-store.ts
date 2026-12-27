import type { Store } from "@efkit/ui/store";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";

/** A store as a component reads it: its value, rendering the component again when it changes. */
export function useStore<A>(store: Store<A>): A {
  const [, force] = hookRuntime.useState(0);
  hookRuntime.useEffect(() => store.subscribe(() => force((value) => value + 1)), [store]);
  return store.get();
}
