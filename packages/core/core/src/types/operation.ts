import type * as Deferred from "effect/Deferred";
import type * as Scope from "effect/Scope";

/** One operation: the scope request values release with and the acquisitions it shares. */
export interface Operation {
  readonly scope: Scope.Closeable;
  readonly cache: Map<object, Deferred.Deferred<unknown, unknown>>;
}
