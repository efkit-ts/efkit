import type { ModuleClass } from "@efkit/core/contracts";
import type { MiddlewareEntry } from "@efkit/events";
import { metadata } from "@efkit/core/extension";
import { changeMetadata } from "../metadata/declarations.js";

/**
 * `@UseChangeMiddleware(...entries)` declares middleware for the change
 * handlers that `@UseChangeTracker` registers on this module for the
 * application's tracker. It takes what `EventModule` takes in `middleware`,
 * and runs after the entries a registration names. Another decorator can
 * apply it for a module, as `@UseStateMachine` does to verify transitions.
 */
export function UseChangeMiddleware(...entries: readonly MiddlewareEntry[]) {
  for (const entry of entries) {
    const middleware =
      typeof entry === "function" ? entry : (entry as { middleware?: unknown }).middleware;
    if (typeof middleware !== "function") {
      throw new TypeError("UseChangeMiddleware takes middleware classes and entries");
    }
  }
  return (target: ModuleClass): void => {
    for (const entry of entries) {
      metadata.add(changeMetadata.middleware, target, entry, true);
    }
  };
}
