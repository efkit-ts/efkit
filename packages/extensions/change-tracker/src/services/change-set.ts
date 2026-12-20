import { Equal, JsonPatch } from "effect";

type JsonPatchOperation = JsonPatch.JsonPatchOperation;
import type { ChangeOp, DeepNullable, Removal, SerializedChange } from "../types/change.js";
import type { DeepPartial, JsonPointer, PointerValue } from "../types/paths.js";
import { clone } from "../lib/clone.js";
import { diff } from "../lib/diff.js";
import { getAt } from "../lib/get-at.js";
import { pointerTokens } from "../lib/pointer-tokens.js";

type Value = Extract<JsonPatchOperation, { op: "add" | "replace" }>["value"];

const operations = ["add", "remove", "replace"] as const;

function isOperation(operation: unknown): operation is JsonPatchOperation {
  if (operation === null || typeof operation !== "object") {
    return false;
  }
  const { op, path } = operation as Partial<JsonPatchOperation>;
  return (
    typeof op === "string" &&
    operations.includes(op as (typeof operations)[number]) &&
    typeof path === "string" &&
    (op === "remove" || "value" in operation)
  );
}

/**
 * One change to an entity, as its handler and its event's predicate read it:
 * the operation, the two snapshots and the JSON Patch between them. A tracked
 * change produces one per notification; `new ChangeSet(serialized)` rebuilds
 * one from what `$serialize()` returned.
 */
export class ChangeSet<T = unknown> {
  readonly #op: ChangeOp;
  readonly #before: T | null;
  readonly #after: T | null;
  #patches: JsonPatch.JsonPatch | undefined;
  readonly #beforeCache = new Map<string, unknown>();
  readonly #afterCache = new Map<string, unknown>();

  constructor(serialized: SerializedChange<T>) {
    const { op, before, after, patches } = serialized;
    if (op !== "create" && op !== "update" && op !== "delete") {
      throw new TypeError(`Unknown change operation: ${String(op)}`);
    }
    const created = op === "create" && before === null && after !== null;
    const updated = op === "update" && before !== null && after !== null;
    const deleted = op === "delete" && before !== null && after === null;
    if (!created && !updated && !deleted) {
      const snapshots = op === "delete" ? "a before and no after" : "a before and an after";
      throw new TypeError(
        `A ${op} change takes ${op === "create" ? "no before and an after" : snapshots}`,
      );
    }
    if (patches !== undefined && !Array.isArray(patches)) {
      throw new TypeError("Change patches must be an array of JSON Patch operations");
    }
    for (const operation of patches ?? []) {
      if (!isOperation(operation)) {
        throw new TypeError(`Invalid change patch: ${JSON.stringify(operation)}`);
      }
    }
    this.#op = op;
    this.#before = before;
    this.#after = after;
    this.#patches = patches;
  }

  get op(): ChangeOp {
    return this.#op;
  }

  /** The entity before the change; `null` for a creation. */
  get before(): T | null {
    return this.#before;
  }

  /** The entity after the change; `null` for a deletion. */
  get after(): T | null {
    return this.#after;
  }

  /**
   * The JSON Patch from `before` to `after`. A creation is one `add` of the
   * whole entity, a deletion one `remove` of it, and an update its field diff,
   * computed when the serialized change carried none.
   */
  get patches(): JsonPatch.JsonPatch {
    if (this.#patches === undefined) {
      const root = this.#after as unknown as Value;
      if (this.#op === "create") {
        this.#patches = [{ op: "add", path: "", value: root }];
      } else if (this.#op === "delete") {
        this.#patches = [{ op: "remove", path: "" }];
      } else {
        this.#patches = diff(this.#before as object, this.#after as object);
      }
    }
    return this.#patches;
  }

  /**
   * Whether the change touches `path`: a patch replaced, added or removed it,
   * a patch below it, or a patch replaced a container above it. A creation
   * touches every path the new entity holds; a deletion every path the old one
   * held.
   */
  has<P extends JsonPointer<T>>(path: P): boolean {
    pointerTokens(path);
    if (this.#op === "update") {
      const prefix = path as string;
      return this.patches.some(
        (operation) =>
          operation.path === prefix ||
          operation.path.startsWith(`${prefix}/`) ||
          prefix.startsWith(`${operation.path}/`),
      );
    }
    return this.#value(path, this.#op === "create" ? "after" : "before") !== undefined;
  }

  /**
   * Whether the field at `path` holds `value` after the change. The path must
   * have changed. A creation reads its new entity, a deletion matches only
   * `null`, and a field the change removed has no value after it: `null`.
   */
  changedTo<P extends JsonPointer<T>>(path: P, value: PointerValue<T, P> | null): boolean {
    if (this.#op === "delete") {
      return value === null;
    }
    if (this.#op === "update" && !this.has(path)) {
      return false;
    }
    return Equal.equals(this.#value(path, "after") ?? null, value);
  }

  /**
   * Whether the field at `path` held `value` before the change, and the path
   * changed. A creation matches only `null`, a deletion reads its old entity,
   * and a field the change added had no value before it: `null`.
   */
  changedFrom<P extends JsonPointer<T>>(path: P, value: PointerValue<T, P> | null): boolean {
    if (this.#op === "create") {
      return value === null;
    }
    return this.has(path) && Equal.equals(this.#value(path, "before") ?? null, value);
  }

  /** Whether the field at `path` changed from `from` to `to`: `changedFrom` and `changedTo`. */
  transition<P extends JsonPointer<T>>(
    path: P,
    from: PointerValue<T, P> | null,
    to: PointerValue<T, P> | null,
  ): boolean {
    return this.changedFrom(path, from) && this.changedTo(path, to);
  }

  /**
   * The changed fields as a partial object. A creation returns its new entity
   * and a deletion `null`. An update returns each field a patch names, with the
   * value it holds after the change; removed fields are `null`, `undefined` or
   * absent as `removedAs` says.
   */
  toJson(options?: { readonly removedAs?: Removal }): DeepNullable<DeepPartial<T>> | null;
  toJson(options: { readonly removedAs: "omit" | "keep" }): DeepPartial<T> | null;
  toJson(options: { readonly removedAs?: Removal } = {}): unknown {
    if (this.#op === "delete") {
      return null;
    }
    if (this.#op === "create") {
      return clone(this.#after);
    }
    const { removedAs = "null" } = options;
    const result: Record<string, unknown> = {};
    for (const operation of this.patches) {
      if (operation.op === "remove" && removedAs === "omit") {
        continue;
      }
      const tokens = pointerTokens(operation.path);
      // An array is one value to a store: a changed element writes the array the snapshot holds.
      const array = this.#arrayIn(tokens);
      let value: unknown;
      if (array) {
        value = clone(array.node);
      } else if (operation.op === "remove") {
        value = removedAs === "null" ? null : undefined;
      } else {
        value = clone(getAt(this.#after!, operation.path));
      }
      this.#write(result, array ? tokens.slice(0, array.depth) : tokens, value);
    }
    return result;
  }

  /** The value of a snapshot at `path`; an absent path reads `undefined`. */
  #value(path: string, side: "before" | "after"): unknown {
    const cache = side === "before" ? this.#beforeCache : this.#afterCache;
    if (!cache.has(path)) {
      cache.set(path, getAt((side === "before" ? this.#before : this.#after) as object, path));
    }
    return cache.get(path);
  }

  /** The array an element of `tokens` belongs to, with its depth below the entity, or `undefined` when the path names no array element. */
  #arrayIn(
    tokens: readonly string[],
  ): { readonly node: unknown[]; readonly depth: number } | undefined {
    let node: unknown = this.#after;
    for (let depth = 0; depth < tokens.length; depth++) {
      if (Array.isArray(node)) {
        return { node, depth };
      }
      node =
        node === null || typeof node !== "object"
          ? undefined
          : (node as Record<string, unknown>)[tokens[depth]!];
    }
    return undefined;
  }

  /** Writes `value` at the end of `tokens`, with every container below `result` that the path needs. */
  #write(result: Record<string, unknown>, tokens: readonly string[], value: unknown): void {
    let container: Record<string, unknown> = result;
    let counterpart: unknown = this.#after;
    for (const token of tokens.slice(0, -1)) {
      counterpart =
        counterpart === null || typeof counterpart !== "object"
          ? undefined
          : (counterpart as Record<string, unknown>)[token];
      const key = Array.isArray(container) ? Number(token) : token;
      let next: unknown = container[key];
      if (next === null || typeof next !== "object") {
        // A new container takes the kind its counterpart holds in the after snapshot.
        next = Array.isArray(counterpart) ? [] : {};
        container[key] = next;
      }
      container = next as Record<string, unknown>;
    }
    const last = tokens.at(-1)!;
    (container as Record<string, unknown>)[Array.isArray(container) ? Number(last) : last] = value;
  }
}
