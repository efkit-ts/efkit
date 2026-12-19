import type { Atom, AtomRegistry } from "effect/reactivity";
import type { Tracked } from "ripple";
import { effect, track } from "ripple";

/**
 * An atom as a component reads it: the registry's value in a tracked value, which the registry's
 * next write updates, so the template that reads it renders again. The subscription lives as long
 * as the component. `track` reads a function as a getter, so an atom whose value is a function is
 * not for `useAtom`: read it with `registry.get`.
 */
export function useAtom<A>(registry: AtomRegistry.AtomRegistry, atom: Atom.Atom<A>): Tracked<A> {
  const value = track<A>(registry.get(atom));
  effect(() =>
    registry.subscribe(atom, (next) => {
      value.value = next;
    }),
  );
  return value;
}
