import { effect, track } from "ripple";
import { Atom, AtomRegistry } from "effect/reactivity";

export const registry = AtomRegistry.make();
export const count = Atom.make(0);
/** How many subscriptions are open, so a test can see the bridge clean up. */
export const open = { count: 0 };
export const doubled = Atom.make((get) => get(count) * 2);

/** The whole bridge, written by the application: a registry subscription feeds a tracked value. */
export function AtomCounter() @{
	const value = track(registry.get(count));
	const twice = track(registry.get(doubled));
	effect(() => {
		open.count += 2;
		const stopCount = registry.subscribe(count, (next) => {
			value.value = next;
		});
		const stopDoubled = registry.subscribe(doubled, (next) => {
			twice.value = next;
		});
		return () => {
			open.count -= 2;
			stopCount();
			stopDoubled();
		};
	});
	<>
		<span class="atom">{`${value.value}/${twice.value}`}</span>
		<button class="atom-inc" onClick={() => registry.update(count, (n) => n + 1)}>+</button>
	</>
}
