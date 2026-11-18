import type {
  MiddlewareClass,
  MiddlewareOptions,
  MiddlewareRegistration,
} from "../types/events.js";

function isMiddleware(value: unknown): value is MiddlewareClass {
  return typeof value === "function";
}

function isScopeOptions(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => key === "scope")
  );
}

function scopeOptions(value: unknown): MiddlewareOptions {
  if (!isScopeOptions(value)) {
    throw new TypeError("Invalid middleware scope options");
  }
  if (typeof value !== "object" || value === null || !("scope" in value)) {
    return {};
  }
  const scope = value.scope;
  if (scope !== undefined && scope !== "local" && scope !== "global") {
    throw new TypeError("Invalid middleware scope");
  }
  return scope === undefined ? {} : { scope };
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
    return [{ middleware: first, parameters: second, scope: options.scope ?? "local" }];
  }
  const last = entries.at(-1);
  const hasOptions = entries.length > 0 && !isMiddleware(last);
  const options = hasOptions ? scopeOptions(last) : {};
  const classes = hasOptions ? entries.slice(0, -1) : entries;
  if (hasOptions && classes.length === 0) {
    throw new TypeError("UseMiddleware requires middleware classes");
  }
  return classes.map((middleware) => {
    if (!isMiddleware(middleware)) {
      throw new TypeError("UseMiddleware requires middleware classes");
    }
    return { middleware, scope: options.scope ?? "local" };
  });
}
