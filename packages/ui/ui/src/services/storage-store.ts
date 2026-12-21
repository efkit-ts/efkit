import type { StateStore } from "../types/store.js";

/** A Web Storage-compatible object: localStorage, sessionStorage or a test double. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

/** What `storageStore` takes: an optional key prefix. */
export interface StorageStoreOptions {
  readonly prefix?: string | undefined;
}

function isStorageLike(value: unknown): value is StorageLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as StorageLike).getItem === "function" &&
    typeof (value as StorageLike).setItem === "function" &&
    typeof (value as StorageLike).removeItem === "function" &&
    typeof (value as StorageLike).key === "function" &&
    typeof (value as StorageLike).length === "number"
  );
}

/** Adapts Web Storage to a `StateStore`, falling back to memory when unavailable. */
export function storageStore(
  storage?: StorageLike | null,
  options?: StorageStoreOptions,
): StateStore {
  const prefix = options?.prefix ?? "";
  const memory = new Map<string, string>();
  let memoryOnly = true;
  try {
    memoryOnly = !isStorageLike(storage);
  } catch {
    memoryOnly = true;
  }
  const fullKey = (key: string) => `${prefix}${key}`;

  const toMemory = () => {
    memoryOnly = true;
  };

  return {
    async set(key, value) {
      memory.set(key, value);
      if (memoryOnly) {
        return;
      }
      try {
        (storage as StorageLike).setItem(fullKey(key), value);
      } catch {
        toMemory();
      }
    },
    async get(key) {
      if (!memoryOnly) {
        try {
          return (storage as StorageLike).getItem(fullKey(key));
        } catch {
          toMemory();
        }
      }
      return memory.get(key) ?? null;
    },
    async remove(key) {
      const previous = memory.get(key) ?? null;
      memory.delete(key);
      if (memoryOnly) {
        return previous;
      }
      try {
        const stored = (storage as StorageLike).getItem(fullKey(key));
        (storage as StorageLike).removeItem(fullKey(key));
        return stored ?? previous;
      } catch {
        toMemory();
        return previous;
      }
    },
    async getAllKeys() {
      if (memoryOnly) {
        return [...memory.keys()];
      }
      try {
        const current = storage as StorageLike;
        const keys: string[] = [];
        for (let index = 0; index < current.length; index += 1) {
          const key = current.key(index);
          if (key !== null && key.startsWith(prefix)) {
            keys.push(key.slice(prefix.length));
          }
        }
        return keys;
      } catch {
        toMemory();
        return [...memory.keys()];
      }
    },
  };
}
