import { JsonPointer } from "effect";
import { clone } from "./clone.js";
import { isRecord } from "./is-record.js";

/**
 * Deep-merges `partial` into `target` where it stands. Two records merge key by
 * key; any other value replaces the target's, as a copy. An `undefined` value
 * leaves the target's value alone.
 */
export function mergeInto(target: Record<string, unknown>, partial: object, path = ""): void {
  for (const key of Object.keys(partial)) {
    const value: unknown = (partial as Record<string, unknown>)[key];
    if (value === undefined) {
      continue;
    }
    const keyPath = `${path}/${JsonPointer.escapeToken(key)}`;
    const current: unknown = target[key];
    if (isRecord(current) && isRecord(value)) {
      mergeInto(current, value, keyPath);
    } else {
      target[key] = clone(value, keyPath);
    }
  }
}
