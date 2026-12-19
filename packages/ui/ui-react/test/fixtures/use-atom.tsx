import { useAtom } from "@efkit/ui-react";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);
export const doubled = Atom.make((get) => get(count) * 2);

export function AtomCounter() {
  const value = useAtom(registry, count);
  const twice = useAtom(registry, doubled);
  return (
    <button className="use-atom" onClick={() => registry.update(count, (n) => n + 1)}>
      {`${value}/${twice}`}
    </button>
  );
}
