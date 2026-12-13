import type { JsonPatch } from "effect";
import type { ChangeOp, ChangeOptions, ChangeState, SerializedChange } from "../types/change.js";
import { applyInPlace } from "../lib/apply-in-place.js";
import { clone } from "../lib/clone.js";
import { datesIn } from "../lib/dates-in.js";
import { diff } from "../lib/diff.js";
import { mergeInto } from "../lib/merge-into.js";
import { ChangeSet } from "./change-set.js";

type Operation = JsonPatch.JsonPatchOperation;

type Value = Extract<Operation, { op: "add" | "replace" }>["value"];

/** The change of one entity: its original snapshot, the working copy and the patch between them. */
export class Change<T extends object = object> {
  readonly #original: T | null;
  #current: T | null;
  #state: ChangeState;
  #patch: JsonPatch.JsonPatch | undefined;
  #dates: readonly (readonly [date: Date, time: number])[] = [];
  readonly #ignore: readonly string[];

  /**
   * @param entity - The entity to copy, or nothing for a change that starts as a creation.
   * @param ignore - Paths to leave out of the patch; the copy keeps their values.
   */
  constructor(entity?: T | null, ignore: ChangeOptions<T>["ignore"] = []) {
    this.#original = entity == null ? null : clone(entity, "", true);
    this.#current = entity == null ? null : clone(entity);
    this.#state = entity == null ? "pending-create" : "normal";
    this.#ignore = ignore as readonly string[];
  }

  /** The frozen snapshot taken before the first mutation; `null` for a creation. */
  get original(): T | null {
    return this.#original;
  }

  /** The working copy every mutation changes; `null` before `create()` and after `delete()`. */
  get current(): T | null {
    return this.#current;
  }

  get state(): ChangeState {
    return this.#state;
  }

  /** Whether there is anything to notify: a creation, a deletion, or a patch that survived the ignored paths. */
  get isDirty(): boolean {
    return this.#state !== "pending-create" && this.toJsonPatches().length > 0;
  }

  get op(): ChangeOp {
    if (this.#state === "pending-create") {
      return "create";
    }
    if (this.#state === "deleted") {
      return "delete";
    }
    return this.#original === null ? "create" : "update";
  }

  /** Gives a change that started as a creation its entity. Only that state accepts it. */
  create(entity: T): this {
    if (this.#state !== "pending-create") {
      throw new Error(
        `Cannot create in state "${this.#state}": only a change without an entity creates one`,
      );
    }
    this.#current = clone(entity);
    this.#state = "normal";
    this.#patch = undefined;
    return this;
  }

  /** Marks the entity deleted. A second call changes nothing. */
  delete(): this {
    if (this.#state === "pending-create") {
      throw new Error('Cannot delete in state "pending-create": call $create() first');
    }
    if (this.#state !== "deleted") {
      this.#state = "deleted";
      this.#current = null;
      this.#patch = undefined;
    }
    return this;
  }

  /** Deep-merges `partial` into the working copy: records merge, any other value replaces. */
  merge(partial: object): this {
    this.#assertMutable();
    mergeInto(this.#current as Record<string, unknown>, partial);
    return this.invalidate();
  }

  /** Replaces the value at an existing JSON Pointer. */
  replace(path: string, value: unknown): this {
    return this.#apply({ op: "replace", path, value });
  }

  /** Adds a property or an array element at a JSON Pointer. */
  add(path: string, value: unknown): this {
    return this.#apply({ op: "add", path, value });
  }

  /** Removes the property or array element at a JSON Pointer. */
  remove(path: string): this {
    return this.#apply({ op: "remove", path });
  }

  /** Writes a property of the working copy; an `undefined` value removes the property. */
  set(property: string | symbol, value: unknown): void {
    this.#assertMutable();
    const current = this.#current as T;
    if (value === undefined) {
      Reflect.deleteProperty(current, property);
    } else {
      Reflect.set(current, property, clone(value, String(property)));
    }
    this.#patch = undefined;
  }

  /** Removes a property of the working copy. */
  unset(property: string | symbol): void {
    this.#assertMutable();
    Reflect.deleteProperty(this.#current as object, property);
    this.#patch = undefined;
  }

  /** Forgets the patch after a nested write the proxy observed. */
  invalidate(): this {
    this.#patch = undefined;
    return this;
  }

  /**
   * The JSON Patch from the original to the working copy, without the ignored
   * paths. A creation adds the whole entity, a deletion removes it, and a change
   * without an entity yields nothing. The patch values refer to the working
   * copy: copy them before keeping the patch.
   */
  toJsonPatches(): JsonPatch.JsonPatch {
    // A date set in place changes no property, so the times decide whether the patch is current.
    if (this.#patch === undefined || this.#dates.some(([date, time]) => date.getTime() !== time)) {
      this.#patch = this.#diff();
      const dates: (readonly [date: Date, time: number])[] = [];
      datesIn(this.#current, (date) => void dates.push([date, date.getTime()]));
      this.#dates = dates;
    }
    return this.#patch;
  }

  /** The change as a new change set reads it: a frozen `before`, a copy of `after`, and detached patch values. */
  changeSet(): ChangeSet<T> {
    return new ChangeSet<T>({
      op: this.op,
      before: this.#original,
      after: this.snapshot(),
      patches: this.toJsonPatches().map(detached),
    });
  }

  /** A copy of the working value: detached, so that later mutations leave it alone. */
  snapshot(): T | null {
    return this.#current === null ? null : clone(this.#current);
  }

  /** The change to store or send: the operation, a copy of each snapshot, and the patch. */
  serialized(): SerializedChange<T> {
    if (this.#state === "pending-create") {
      throw new Error("Cannot serialize a change before $create()");
    }
    return {
      op: this.op,
      before: this.#original === null ? null : clone(this.#original),
      after: this.snapshot(),
      patches: this.toJsonPatches().map(detached),
    };
  }

  #assertMutable(): void {
    if (this.#state === "pending-create") {
      throw new Error('Cannot mutate in state "pending-create": call $create() first');
    }
    if (this.#state === "deleted") {
      throw new Error('Cannot mutate in state "deleted": the entity is marked deleted');
    }
  }

  /** Applies one JSON Patch operation to the working copy where it stands. */
  #apply(operation: {
    readonly op: "add" | "replace" | "remove";
    readonly path: string;
    readonly value?: unknown;
  }): this {
    this.#assertMutable();
    applyInPlace(this.#current as object, operation);
    return this.invalidate();
  }

  #diff(): JsonPatch.JsonPatch {
    if (this.#state === "pending-create") {
      return [];
    }
    if (this.#state === "deleted") {
      return [{ op: "remove", path: "" }];
    }
    const patch =
      this.#original === null
        ? ([
            { op: "add", path: "", value: this.#current as unknown as Value },
          ] as JsonPatch.JsonPatch)
        : diff(this.#original, this.#current as T);
    return this.#ignore.length === 0
      ? patch
      : patch.filter(
          (operation) =>
            !this.#ignore.some(
              (path) => operation.path === path || operation.path.startsWith(`${path}/`),
            ),
        );
  }
}

/** The operation with a copy of its value, so that the working copy and the patch part ways. */
function detached(operation: Operation): Operation {
  const value = operation.op === "remove" ? undefined : operation.value;
  return value !== null && typeof value === "object"
    ? ({ ...operation, value: clone(value) } as Operation)
    : operation;
}
