import type { MiddlewareRegistration } from "../types/events.js";
import { isMiddleware } from "./is-middleware.js";
import { scopeOptions } from "./middleware-scope-options.js";

export function middlewareEntry(entry: unknown): MiddlewareRegistration {
  if (isMiddleware(entry)) {
    return { middleware: entry, scope: "local" };
  }
  if (typeof entry !== "object" || entry === null || !("middleware" in entry)) {
    throw new TypeError("EventModule middleware entries must be classes or { middleware } objects");
  }
  const { middleware, parameters, ...rest } = entry as {
    readonly middleware: unknown;
    readonly parameters?: unknown;
  };
  if (!isMiddleware(middleware)) {
    throw new TypeError("EventModule middleware entries must be classes or { middleware } objects");
  }
  const options = scopeOptions(rest);
  return {
    middleware,
    ...("parameters" in entry ? { parameters } : {}),
    ...options,
    scope: options.scope ?? "local",
  };
}
