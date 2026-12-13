import type { JsonPointer, PointerValue } from "../types/paths.js";
import { getAt } from "../lib/get-at.js";

/**
 * The value an entity holds at one of its JSON Pointers, or `undefined` when
 * the entity is `null` or the path stops short of the value.
 */
export function valueAt<T, P extends JsonPointer<T>>(
  entity: T | null | undefined,
  path: P,
): PointerValue<T, P> | undefined {
  return getAt(entity as object, path) as PointerValue<T, P> | undefined;
}
