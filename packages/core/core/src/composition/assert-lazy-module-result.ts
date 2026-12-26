import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import type { ModuleClass } from "../types/core.js";

export function assertLazyModuleResult(
  result: unknown,
  owner: ModuleClass,
  module: ModuleClass,
): void {
  if (Predicate.isPromise(result)) {
    // Composition reports the invalid return synchronously, even if the Promise rejects later.
    void result.catch(() => {});
  }
  if (Effect.isEffect(result) || Predicate.isPromiseLike(result)) {
    throw new TypeError(
      `${owner.name} lazy options for ${module.name} must return a synchronous value`,
    );
  }
}
