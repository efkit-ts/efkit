import { Equal, JsonPatch, JsonPointer } from "effect";

type JsonPatchOperation = JsonPatch.JsonPatchOperation;
import { isRecord } from "./is-record.js";

type Value = Extract<JsonPatchOperation, { op: "add" | "replace" }>["value"];

const json = (value: unknown): Value => value as Value;

/**
 * The JSON Patch that turns `before` into `after`: `add`, `remove` and
 * `replace` operations, in sorted key order. Two records or two arrays compare
 * property by property and element by element, two dates by time, and two
 * primitives when `Equal.equals` says so. Any other pair is replaced as a
 * whole. Patch values refer to `after`: copy them before keeping the patch.
 */
export function diff(before: object, after: object): JsonPatchOperation[] {
  const patch: JsonPatchOperation[] = [];
  walk(before, after, "", patch);
  return patch;
}

function walk(before: unknown, after: unknown, path: string, patch: JsonPatchOperation[]): void {
  if (before === after) {
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const shared = Math.min(before.length, after.length);
    for (let index = 0; index < shared; index++) {
      // An array element that is absent or undefined is null, as JSON writes it.
      walk(before[index] ?? null, after[index] ?? null, `${path}/${index}`, patch);
    }
    for (let index = before.length - 1; index >= after.length; index--) {
      patch.push({ op: "remove", path: `${path}/${index}` });
    }
    for (let index = before.length; index < after.length; index++) {
      patch.push({ op: "add", path: `${path}/${index}`, value: json(after[index] ?? null) });
    }
    return;
  }
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) => {
      if (a < b) {
        return -1;
      }
      if (a > b) {
        return 1;
      }
      return 0;
    });
    for (const key of keys) {
      const keyPath = `${path}/${JsonPointer.escapeToken(key)}`;
      if (!Object.hasOwn(before, key)) {
        patch.push({ op: "add", path: keyPath, value: json(after[key]) });
      } else if (!Object.hasOwn(after, key)) {
        patch.push({ op: "remove", path: keyPath });
      } else {
        walk(before[key], after[key], keyPath, patch);
      }
    }
    return;
  }
  // Dates are compared here, not with `Equal`: it caches a verdict per pair of objects.
  const equal =
    before instanceof Date && after instanceof Date
      ? before.getTime() === after.getTime() ||
        (Number.isNaN(before.getTime()) && Number.isNaN(after.getTime()))
      : typeof before !== "object" && typeof after !== "object" && Equal.equals(before, after);
  if (!equal) {
    patch.push({ op: path === "" ? "add" : "replace", path, value: json(after) });
  }
}
