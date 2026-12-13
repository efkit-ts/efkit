import type { MiddlewareOptions } from "../types/events.js";

function isMiddlewareOptions(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => key === "scope" || key === "id" || key === "replace")
  );
}

function validateScope(scope: unknown): "local" | undefined {
  if (scope === "global") {
    throw new TypeError(
      'App-wide middleware is declared in events.middleware; "global" is not a middleware option here',
    );
  }
  if (scope !== undefined && scope !== "local") {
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

export function scopeOptions(value: unknown): MiddlewareOptions {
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
