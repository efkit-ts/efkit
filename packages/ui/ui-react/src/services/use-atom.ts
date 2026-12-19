import type { Atom, AtomRegistry } from "effect/reactivity";
import { useSyncExternalStore } from "react";

/**
 * An atom as a component reads it: the registry's value, which renders the component again when
 * the registry writes the atom. The subscription lives as long as the component.
 */
export function useAtom<A>(registry: AtomRegistry.AtomRegistry, atom: Atom.Atom<A>): A {
  return useSyncExternalStore(
    (notify) => registry.subscribe(atom, notify),
    () => registry.get(atom),
    () => registry.get(atom),
  );
}
