/** A value a component or service reads and follows. */
export interface Store<A> {
  get(this: void): A;
  subscribe(this: void, reader: (value: A) => void): () => void;
}

/** A store that can be written. */
export interface WritableStore<A> extends Store<A> {
  set(this: void, value: A): void;
}
