import { createStore, type Store, type WritableStore } from "@efkit/ui/store";
import { useStore } from "@efkit/ui-ripple/store";

const source = createStore(0);
let listeners = 0;

export const count: WritableStore<number> = {
  get: () => source.get(),
  set: (next) => source.set(next),
  subscribe: (reader) => {
    listeners += 1;
    const stop = source.subscribe(reader);
    return () => {
      listeners -= 1;
      stop();
    };
  },
};

export const listenersOfCount = () => listeners;

export const doubled: Store<number> = {
  get: () => count.get() * 2,
  subscribe: (reader) => count.subscribe(() => reader(count.get() * 2)),
};

export const callback = createStore<() => number>(() => 1);

export function StoreCounter() @{
	const value = useStore(count);
	const twice = useStore(doubled);
	<>
		<span class="use-store">{`${value.value}/${twice.value}`}</span>
		<button class="use-store-inc" onClick={() => count.set(value.value + 1)}>+</button>
	</>
}

export function FunctionStore() @{
	const value = useStore(callback);
	<button class="use-store-fn" onClick={() => callback.set(() => 2)}>{value.value()}</button>
}
