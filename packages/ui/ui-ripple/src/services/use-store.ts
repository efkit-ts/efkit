import type { Store } from "@efkit/ui/store";
import type { Tracked } from "ripple";
import { effect, track } from "ripple";

/**
 * A store as a component reads it: the store's value in a tracked value, which the store's next
 * write updates, so the template that reads it renders again. The subscription lives as long as
 * the component.
 */
export function useStore<A>(store: Store<A>): Tracked<A> {
  // Start from a non-function value so a function-valued store is not read as a getter.
  const value = track<A>(undefined as A);
  value.value = store.get();
  effect(() =>
    store.subscribe((next) => {
      value.value = next;
    }),
  );
  return value;
}
