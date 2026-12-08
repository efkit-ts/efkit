import { Predicate } from "effect";
import type { ApiSpec } from "../types/api-doc.js";

function replacesEntry(path: readonly string[]): boolean {
  // Operations and component schemas are complete definitions, not patches.
  return (
    (path.length === 2 && path[0] === "operations") ||
    (path.length === 3 &&
      ((path[0] === "components" && path[1] === "schemas") ||
        (path[0] === "paths" && /^(get|put|post|delete|options|head|patch|trace)$/.test(path[2]!))))
  );
}

export function mergeSpecs(
  base: ApiSpec,
  generated: ApiSpec,
  path: readonly string[] = [],
): ApiSpec {
  const entries = new Map(Object.entries(base));
  for (const [key, value] of Object.entries(generated)) {
    const existing = entries.get(key);
    const field = [...path, key];
    entries.set(
      key,
      !replacesEntry(field) &&
        Predicate.isObject(existing) &&
        Predicate.isObject(value) &&
        typeof existing["$ref"] !== "string" &&
        typeof value["$ref"] !== "string"
        ? mergeSpecs(existing, value, field)
        : value,
    );
  }
  return Object.fromEntries(entries);
}
