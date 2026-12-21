import type { Store } from "@efkit/ui/store";
import { useCallback, useSyncExternalStore } from "react";

/**
 * A store as a component reads it: the store's value, which renders the component again when the
 * store changes. The subscription lives as long as the component.
 */
export function useStore<A>(store: Store<A>): A {
  const subscribe = useCallback(
    (notify: () => void) =>
      store.subscribe(() => {
        notify();
      }),
    [store],
  );
  const get = useCallback(() => store.get(), [store]);
  return useSyncExternalStore(subscribe, get, get);
}
