import { cloneDeep } from "es-toolkit/object/cloneDeep";
import { mergeWith } from "es-toolkit/object/mergeWith";

/**
 * Merges `source` over a deep copy of `target`; neither input changes. Plain objects merge key by
 * key, an array or any other value replaces, and an `undefined` source value leaves the target's.
 */
export function deepMerge<T extends object, S extends object>(target: T, source: S): T & S {
  return mergeWith(cloneDeep(target), source, (_current: unknown, value: unknown) =>
    Array.isArray(value) ? cloneDeep(value) : undefined,
  ) as T & S;
}
