import type { JsonPatch } from "effect";
import type { Change } from "../services/change.js";
import type { DeepPartial, JsonPointer, PointerValue } from "./paths.js";

/** Where a tracked entity is: not created yet, mutable, or marked deleted. */
export type ChangeState = "pending-create" | "normal" | "deleted";

/** What a change does to its entity: bring it into existence, update it, or remove it. */
export type ChangeOp = "create" | "update" | "delete";

/** How `ChangeSet.toJson()` writes a removed field: absent, `undefined`, or `null`. */
export type Removal = "omit" | "keep" | "null";

/** @typeParam T - The tracked entity type, which determines the paths that can be ignored. */
export interface ChangeOptions<T> {
  /** Paths left out of the diff, descendants included. The working copy keeps their values. */
  readonly ignore?: readonly JsonPointer<T>[];
}

/** A change as `$serialize()` returns it: the two snapshots and the patch from `before` to `after`. */
export interface SerializedChange<T = unknown> {
  readonly op: ChangeOp;
  /** The entity before the change; `null` for a creation. */
  readonly before: T | null;
  /** The entity after the change; `null` for a deletion. */
  readonly after: T | null;
  /** The patch from `before` to `after`. A change set computes it from the snapshots when absent. */
  readonly patches?: JsonPatch.JsonPatch;
}

/**
 * The working copy `track()` returns: read and write it as its entity. Direct,
 * nested and array writes touch the copy, never the original, and `$` methods
 * reach the change below it.
 */
export type Tracked<T extends object> = { -readonly [K in keyof T]: T[K] } & {
  /** The change below the working copy. */
  readonly $change: Change<T>;
  /** Deep-merges `partial` into the copy; an array, a `Date` or another non-record value replaces. */
  $merge(partial: DeepPartial<T>): void;
  /** Replaces the value at an existing path. */
  $replace<P extends JsonPointer<T>>(path: P, value: PointerValue<T, P>): void;
  /** Adds a property or an array element at a path. */
  $add<P extends JsonPointer<T>>(path: P, value: PointerValue<T, P>): void;
  /** Removes the property or array element at a path. */
  $remove<P extends JsonPointer<T>>(path: P): void;
  /** Sets the entity of a change that started without one. */
  $create(entity: T): void;
  /** Marks the entity deleted. Later mutations fail. */
  $delete(): void;
  /** Whether the change has anything to notify: a creation, a deletion, or an update outside the ignored paths. */
  readonly $isDirty: boolean;
  /** A copy of the working value, or `null` once it is deleted or before `$create()`. */
  $snapshot(): T | null;
  /** The change as a value to store or send: `{ op, before, after, patches }`, each a copy. */
  $serialize(): SerializedChange<T>;
};

/** `DeepPartial<T>` with `null` wherever the change removed a field. */
export type DeepNullable<T> = T extends readonly unknown[] | Date | Function
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepNullable<T[K]> | null }
    : T;
