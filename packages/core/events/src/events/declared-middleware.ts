import type { ModuleClass } from "@efkit/core/contracts";
import type { EventUse, MiddlewareRegistration } from "../types/events.js";
import { middlewareEntry } from "./middleware-entry.js";

export interface DeclaredMiddleware {
  readonly registration: MiddlewareRegistration;
  readonly owner: ModuleClass;
}

/** The module-level middleware declared in registration options, in declaration order. */
export function declaredMiddleware(uses: readonly EventUse[]): readonly DeclaredMiddleware[] {
  return uses.flatMap(({ owner, options }) => {
    const entries = options?.middleware;
    if (entries === undefined) {
      return [];
    }
    if (!Array.isArray(entries)) {
      throw new TypeError("EventModule middleware must be an array");
    }
    return entries.map((entry) => ({ registration: middlewareEntry(entry), owner }));
  });
}
