import type { ModuleClass } from "@efkit/core/contracts";
import type { AppMiddlewareEntry, MiddlewareClass } from "../types/events.js";
import type { DeclaredMiddleware } from "./declared-middleware.js";
import { isMiddleware } from "./is-middleware.js";
import { scopeOptions } from "./middleware-scope-options.js";

const malformed = "events.middleware entries must be classes or { middleware } objects";

/** Validates one entry and returns its middleware class, parameters and id. */
function appEntry(entry: unknown) {
  if (isMiddleware(entry)) {
    return { middleware: entry as MiddlewareClass, rest: {} as Record<string, unknown> };
  }
  if (typeof entry !== "object" || entry === null || !("middleware" in entry)) {
    throw new TypeError(malformed);
  }
  const { middleware, ...rest } = entry as { readonly middleware: unknown } & Record<
    string,
    unknown
  >;
  if (!isMiddleware(middleware)) {
    throw new TypeError(malformed);
  }
  // Scope and replacement belong to module and handler options; the list itself is app-wide.
  for (const key of Object.keys(rest)) {
    if (key !== "parameters" && key !== "id") {
      throw new TypeError(
        `events.middleware entries take middleware, parameters and id only; "${key}" is a module or handler option`,
      );
    }
  }
  return { middleware: middleware as MiddlewareClass, rest };
}

/**
 * The app-wide `events.middleware` list as the global group `owner` maintains. Every entry
 * applies to all handlers; a module or handler replaces a slot by its `id`.
 */
export function appMiddleware(
  entries: readonly AppMiddlewareEntry[] | undefined,
  owner: ModuleClass,
): readonly DeclaredMiddleware[] {
  if (entries === undefined) {
    return [];
  }
  if (!Array.isArray(entries)) {
    throw new TypeError("events.middleware must be an array");
  }
  return entries.map((entry) => {
    const { middleware, rest } = appEntry(entry);
    const { id } = scopeOptions("id" in rest ? { id: rest.id as string } : {});
    return {
      registration: {
        middleware,
        ...("parameters" in rest ? { parameters: rest.parameters } : {}),
        ...(id === undefined ? {} : { id }),
        scope: "global",
      },
      owner,
    };
  });
}
