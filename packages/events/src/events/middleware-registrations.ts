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

function isMiddlewareOptions(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => key === "scope" || key === "id" || key === "replace")
  );
}

function validateScope(scope: unknown): "local" | "global" | undefined {
  if (scope !== undefined && scope !== "local" && scope !== "global") {
    throw new TypeError("Invalid middleware scope");
  }
  return scope;
}

function validateId(id: unknown): string | undefined {
  if (id !== undefined && (typeof id !== "string" || id.trim().length === 0)) {
    throw new TypeError("Middleware id must be a non-empty string");
  }
  return id;
}

function validateReplace(replace: unknown): boolean | undefined {
  if (replace !== undefined && typeof replace !== "boolean") {
    throw new TypeError("Invalid middleware replacement option");
  }
  return replace;
}

function scopeOptions(value: unknown): MiddlewareOptions {
  if (!isMiddlewareOptions(value)) {
    throw new TypeError("Invalid middleware options");
  }
  if (typeof value !== "object" || value === null) {
    throw new TypeError("Invalid middleware options");
  }
  const scope = validateScope("scope" in value ? value.scope : undefined);
  const id = validateId("id" in value ? value.id : undefined);
  const replace = validateReplace("replace" in value ? value.replace : undefined);
  if (replace === true) {
    if (id === undefined) {
      throw new TypeError("Middleware replacement requires an id");
    }
    return { ...(scope === undefined ? {} : { scope }), id, replace: true };
  }
  return { ...(scope === undefined ? {} : { scope }), ...(id === undefined ? {} : { id }) };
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
