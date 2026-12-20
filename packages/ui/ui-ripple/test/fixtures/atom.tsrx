import { useAtom } from "@efkit/ui-ripple";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);
export const doubled = Atom.make((get) => get(count) * 2);
export const atoms = [count, doubled];

export function AtomCounter() @{
	const value = useAtom(registry, count);
	const twice = useAtom(registry, doubled);
	<>
		<span class="atom">{`${value.value}/${twice.value}`}</span>
		<button class="atom-inc" onClick={() => registry.update(count, (n) => n + 1)}>+</button>
	</>
}
