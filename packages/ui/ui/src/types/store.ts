/** A value a component or service reads and follows. */
export interface Store<A> {
  get(this: void): A;
  subscribe(this: void, reader: (value: A) => void): () => void;
}

/** A store that can be written. */
export interface WritableStore<A> extends Store<A> {
  set(this: void, value: A): void;
}

/** A string key-value store with asynchronous reads and writes, such as Web Storage. */
export interface StateStore {
  set(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | null>;
  remove(key: string): Promise<string | null>;
  getAllKeys(): Promise<string[]>;
}
