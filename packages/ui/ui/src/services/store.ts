import type { WritableStore } from "../types/store.js";

/** A store that tells its readers when it changes. */
export function createStore<A>(initial: A): WritableStore<A> {
  let value = initial;
  const readers = new Set<(value: A) => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) {
        return;
      }
      value = next;
      for (const reader of readers) {
        reader(value);
      }
    },
    subscribe: (reader) => {
      readers.add(reader);
      return () => {
        readers.delete(reader);
      };
    },
  };
}
