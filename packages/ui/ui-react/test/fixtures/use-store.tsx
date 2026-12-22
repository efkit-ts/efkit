import { useStore } from "@efkit/ui-react/store";
import { createStore, type Store, type WritableStore } from "@efkit/ui/store";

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

export function StoreCounter() {
  const value = useStore(count);
  const twice = useStore(doubled);
  return (
    <button className="use-store" onClick={() => count.set(value + 1)}>
      {`${value}/${twice}`}
    </button>
  );
}
