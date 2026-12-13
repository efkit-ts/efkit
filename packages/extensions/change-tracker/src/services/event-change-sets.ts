import type { ChangeEvent } from "../types/events.js";
import type { ChangeSet } from "./change-set.js";

type Entry = readonly [token: ChangeEvent<unknown>, change: ChangeSet<unknown>];

/**
 * The change sets a `CompositeChangeHandler` receives: one per event the
 * handler declared, each read back by its event.
 */
export class EventChangeSets {
  readonly #entries: ReadonlyMap<symbol, Entry>;

  constructor(entries: Iterable<Entry>) {
    this.#entries = new Map([...entries].map((entry) => [entry[0].id, entry]));
  }

  /** How many events matched. */
  get size(): number {
    return this.#entries.size;
  }

  /** The change set of `token`; fails when the event did not match this batch. */
  get<T>(token: ChangeEvent<T>): ChangeSet<T> {
    const entry = this.#entries.get(token.id);
    if (entry === undefined) {
      throw new Error(`No change set for ${token.name}: the event did not match this batch`);
    }
    return entry[1] as ChangeSet<T>;
  }

  has(token: ChangeEvent<unknown>): boolean {
    return this.#entries.has(token.id);
  }

  /** The matched events, in the order the handler declared them. */
  *keys(): IterableIterator<ChangeEvent<unknown>> {
    for (const [token] of this.#entries.values()) {
      yield token;
    }
  }
}
