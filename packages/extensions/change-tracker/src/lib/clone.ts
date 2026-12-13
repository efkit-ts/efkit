import { JsonPointer } from "effect";

const tag = (value: object): string => Object.prototype.toString.call(value);

/** An own data property of a copy, whatever the prototype declares. */
const data = (value: unknown): PropertyDescriptor => ({
  value,
  enumerable: true,
  writable: true,
  configurable: true,
});

const label = (path: string): string => path || "/";

/**
 * Copies a value a tracked entity may hold: JSON data, the own enumerable
 * properties of an instance with its prototype, or a `Date`. A property whose
 * value is `undefined` is absent, as it is in JSON, and an array's `undefined`
 * element is `null`. A copy never shares a nested value with its source, and
 * its dates are copied as well, so that setting a time never reaches past
 * the copy.
 *
 * @param path - The JSON Pointer to `value`, for error messages.
 * @param frozen - Whether to freeze the copy and everything below it.
 */
export function clone<T>(value: T, path = "", frozen = false): T {
  return copy(value, path, frozen, new Set()) as T;
}

function copy(value: unknown, path: string, frozen: boolean, parents: Set<object>): unknown {
  if (value === null || typeof value !== "object") {
    if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") {
      throw new TypeError(
        `A tracked entity holds JSON values and Dates: ${label(path)} is a ${typeof value}`,
      );
    }
    return value;
  }
  if (value instanceof Date) {
    return Object.freeze(value);
  }
  if (parents.has(value)) {
    throw new TypeError(`A tracked entity is a tree: ${label(path)} refers back to an ancestor`);
  }
  parents.add(value);
  const copied = Array.isArray(value)
    ? copyArray(value, path, frozen, parents)
    : copyObject(value, path, frozen, parents);
  parents.delete(value);
  return copied;
}

function copyArray(value: readonly unknown[], path: string, frozen: boolean, parents: Set<object>) {
  const items = value.map((item, index) =>
    item === undefined ? null : copy(item, `${path}/${index}`, frozen, parents),
  );
  return frozen ? Object.freeze(items) : items;
}

function copyObject(value: object, path: string, frozen: boolean, parents: Set<object>) {
  if (tag(value) !== "[object Object]") {
    throw new TypeError(
      `A tracked entity holds JSON values and Dates: ${label(path)} is a ${kindOf(value)}`,
    );
  }
  const result = Object.create(Object.getPrototypeOf(value)) as Record<string, unknown>;
  const descriptors: Record<string, PropertyDescriptor> = {};
  for (const key of Object.keys(value)) {
    const item: unknown = (value as Record<string, unknown>)[key];
    if (item !== undefined) {
      descriptors[key] = data(
        copy(item, `${path}/${JsonPointer.escapeToken(key)}`, frozen, parents),
      );
    }
  }
  Object.defineProperties(result, descriptors);
  return frozen ? Object.freeze(result) : result;
}

function kindOf(value: object): string | undefined {
  return (value as { constructor?: { name?: string } }).constructor?.name;
}
