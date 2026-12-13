import type { ChangeOptions, Tracked } from "../types/change.js";
import { clone } from "../lib/clone.js";
import { Change } from "./change.js";

/** Whether a value is a container the nested proxy wraps: an object that is not a `Date`. */
const isContainer = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !(value instanceof Date);

/**
 * Wraps `entity` in the working copy of a new `Change`. The copy keeps the
 * entity's prototype, so its methods read and write the copy through the proxy,
 * and each nested container reaches the application as a proxy that reports
 * writes back to the change.
 *
 * @param entity - The entity to track, or `null` for a change that starts as a creation.
 */
export function track<T extends object>(
  entity: T | null | undefined,
  options?: ChangeOptions<T>,
): Tracked<T> {
  if (entity != null && (typeof entity !== "object" || Array.isArray(entity))) {
    throw new TypeError("track() takes an entity object, or null for a creation");
  }
  const change = new Change<T>(entity, options?.ignore);
  const target = Object.create(entity === null ? Object.prototype : Object.getPrototypeOf(entity));
  const nested = new WeakMap<object, object>();

  const wrap = (value: object): object => {
    const known = nested.get(value);
    if (known !== undefined) {
      return known;
    }
    // The proxy is the receiver: a method of a nested value writes through the traps below it.
    const proxy: object = new Proxy(value, {
      get(container, property) {
        const item: unknown = Reflect.get(container, property, proxy);
        return isContainer(item) ? wrap(item) : item;
      },
      set(container, property, value) {
        write(container, property, value);
        change.invalidate();
        return true;
      },
      deleteProperty(container, property) {
        Reflect.deleteProperty(container, property);
        change.invalidate();
        return true;
      },
    });
    nested.set(value, proxy);
    return proxy;
  };

  const dollar = {
    $merge: (partial: object) => change.merge(partial),
    $replace: (path: string, value: unknown) => change.replace(path, value),
    $add: (path: string, value: unknown) => change.add(path, value),
    $remove: (path: string) => change.remove(path),
    $create: (created: T) => {
      if (created === null || typeof created !== "object" || Array.isArray(created)) {
        throw new TypeError("$create() takes the entity object");
      }
      change.create(created);
      Object.setPrototypeOf(target, Object.getPrototypeOf(created));
    },
    $delete: () => change.delete(),
    $snapshot: () => change.snapshot(),
    $serialize: () => change.serialized(),
  };

  const proxy: object = new Proxy(target, {
    get(_, property) {
      if (property === "$change") {
        return change;
      }
      if (property === "$isDirty") {
        return change.isDirty;
      }
      const method =
        typeof property === "string" ? dollar[property as keyof typeof dollar] : undefined;
      if (method !== undefined) {
        return method;
      }
      const current = change.current;
      if (current === null) {
        return undefined;
      }
      const value: unknown = Reflect.get(current, property, proxy);
      return isContainer(value) ? wrap(value) : value;
    },
    set(_, property, value) {
      change.set(property, value);
      return true;
    },
    deleteProperty(_, property) {
      change.unset(property);
      return true;
    },
    has(_, property) {
      const current = change.current;
      return current !== null && property in current;
    },
    ownKeys() {
      const current = change.current;
      return current === null ? [] : Reflect.ownKeys(current);
    },
    getOwnPropertyDescriptor(_, property) {
      const current = change.current;
      if (current === null) {
        return undefined;
      }
      const descriptor = Reflect.getOwnPropertyDescriptor(current, property);
      return descriptor === undefined ? undefined : { ...descriptor, configurable: true };
    },
  });
  return proxy as Tracked<T>;
}

/** Writes a nested property in place; an `undefined` value removes it and a container is copied first. */
function write(container: object, property: string | symbol, value: unknown): void {
  if (value === undefined) {
    Reflect.deleteProperty(container, property);
  } else {
    Reflect.set(container, property, clone(value, String(property)));
  }
}
