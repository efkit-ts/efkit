import type { MiddlewareRegistration } from "../types/events.js";
import { isMiddleware } from "./is-middleware.js";
import { scopeOptions } from "./middleware-scope-options.js";

function isScopeOptions(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => key === "scope")
  );
}

export function middlewareRegistrations(
  entries: readonly unknown[],
): readonly MiddlewareRegistration[] {
  const first = entries[0];
  const second = entries[1];
  if (
    isMiddleware(first) &&
    entries.length >= 2 &&
    !isMiddleware(second) &&
    (entries.length === 3 || !isScopeOptions(second))
  ) {
    if (entries.length > 3) {
      throw new TypeError("Parameterized middleware requires one class");
    }
    const options = entries.length === 3 ? scopeOptions(entries[2]) : {};
    return [
      {
        middleware: first,
        ...(second === undefined ? {} : { parameters: second }),
        ...options,
        scope: options.scope ?? "local",
      },
    ];
  }
  const last = entries.at(-1);
  const hasOptions = entries.length > 0 && !isMiddleware(last);
  const options = hasOptions ? scopeOptions(last) : {};
  const classes = hasOptions ? entries.slice(0, -1) : entries;
  if (hasOptions && classes.length === 0) {
    throw new TypeError("UseMiddleware requires middleware classes");
  }
  if (options.id !== undefined && classes.length !== 1) {
    throw new TypeError("A middleware id requires exactly one class");
  }
  return classes.map((middleware) => {
    if (!isMiddleware(middleware)) {
      throw new TypeError("UseMiddleware requires middleware classes");
    }
    return { middleware, ...options, scope: options.scope ?? "local" };
  });
}
