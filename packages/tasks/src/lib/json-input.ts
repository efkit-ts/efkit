/** The result of validating a value as JSON data: a frozen copy, or why it was rejected. */
export type JsonSnapshot =
  | { readonly valid: true; readonly value: unknown }
  | { readonly valid: false; readonly reason: string };

type Visit =
  | { readonly ok: true; readonly out: unknown }
  | { readonly ok: false; readonly reason: string };

function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Checks that `value` is plain JSON data and copies it, so later mutation of the caller's value
 * cannot change the copy. Rejects what JSON would drop or change: `undefined`, non-finite
 * numbers, bigint, functions, symbols, cycles, sparse arrays and non-plain objects.
 */
export function snapshotJson(value: unknown): JsonSnapshot {
  const ancestors = new Set<object>();
  const visit = (input: unknown, path: string): Visit => {
    if (input === null) {
      return { ok: true, out: null };
    }
    switch (typeof input) {
      case "string":
      case "boolean":
        return { ok: true, out: input };
      case "number":
        return Number.isFinite(input)
          ? { ok: true, out: input }
          : { ok: false, reason: `${path} is not a finite number` };
      case "object":
        break;
      default:
        return { ok: false, reason: `${path} is a ${typeof input}, which JSON cannot carry` };
    }
    const object = input as object;
    if (ancestors.has(object)) {
      return { ok: false, reason: `${path} refers to itself` };
    }
    ancestors.add(object);
    try {
      if (Array.isArray(object)) {
        const copy: unknown[] = [];
        for (let index = 0; index < object.length; index++) {
          if (!(index in object)) {
            return { ok: false, reason: `${path}[${index}] is missing in a sparse array` };
          }
          const item = visit(object[index], `${path}[${index}]`);
          if (!item.ok) {
            return item;
          }
          copy.push(item.out);
        }
        return { ok: true, out: Object.freeze(copy) };
      }
      const keys = Object.keys(object);
      if (!isPlain(object)) {
        return { ok: false, reason: `${path} is not a plain object` };
      }
      if (Reflect.ownKeys(object).length !== keys.length) {
        return { ok: false, reason: `${path} has a symbol or non-enumerable property` };
      }
      const copy: Record<string, unknown> = {};
      for (const key of keys) {
        const item = visit((object as Record<string, unknown>)[key], `${path}.${key}`);
        if (!item.ok) {
          return item;
        }
        copy[key] = item.out;
      }
      return { ok: true, out: Object.freeze(copy) };
    } finally {
      ancestors.delete(object);
    }
  };
  const result = visit(value, "input");
  return result.ok ? { valid: true, value: result.out } : { valid: false, reason: result.reason };
}
