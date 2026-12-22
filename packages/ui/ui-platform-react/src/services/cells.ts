import type { Cell } from "@efkit/ui-platform/router";

/**
 * The cells a router keeps its address and its shown route in, with the readers of every cell
 * told when one is written.
 */
export interface Cells {
  /** Makes a cell, `{ value }`, which tells the readers when it is written. */
  cell<T>(this: void, initial: T): Cell<T>;
  /** Adds a reader of every cell; returns what removes it. */
  subscribe(this: void, reader: () => void): () => void;
  /** A number that changes each time a cell is written: what a reader takes as its snapshot. */
  revision(this: void): number;
}

/** The cells of one page: plain values that tell their readers, as a renderer's reactivity does. */
export function createCells(): Cells {
  const readers = new Set<() => void>();
  let revision = 0;
  const written = () => {
    revision += 1;
    for (const reader of readers) {
      reader();
    }
  };
  return {
    cell: (initial) => {
      let value = initial;
      return {
        get value() {
          return value;
        },
        set value(next) {
          if (!Object.is(next, value)) {
            value = next;
            written();
          }
        },
      };
    },
    subscribe(reader) {
      readers.add(reader);
      return () => {
        readers.delete(reader);
      };
    },
    revision: () => revision,
  };
}
