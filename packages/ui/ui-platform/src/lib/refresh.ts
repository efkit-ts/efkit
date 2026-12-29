import * as Fiber from "effect/Fiber";
import { refreshScope } from "./refresh-scope.js";

/**
 * Asks, from a server action, that the browser shows the page again before the call settles, so
 * what the action changed and what the page shows agree when the call returns.
 */
export function refresh(): void {
  const scope = Fiber.getCurrent()?.getRef(refreshScope);
  if (!scope) {
    throw new Error("refresh() is for a server action, called while it runs");
  }
  scope.requested = true;
}
