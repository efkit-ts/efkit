import { Predicate } from "effect";
import type { ApiSpec } from "../types/api-document.js";

function replacesDefinition(path: readonly string[]) {
  return (
    (path.length === 3 &&
      path[0] === "paths" &&
      /^(get|put|post|delete|options|head|patch|trace)$/.test(path[2]!)) ||
    (path.length === 2 && path[0] === "operations") ||
    (path.length === 3 && path[0] === "components" && path[1] === "schemas")
  );
}

function isReference(value: ApiSpec) {
  return Object.hasOwn(value, "$ref") && typeof value.$ref === "string";
}

function merge(base: ApiSpec, generated: ApiSpec, path: readonly string[]): ApiSpec {
  return Object.fromEntries(
    Object.entries({ ...base, ...generated }).map(([key, value]) => {
      const next = [...path, key];
      const previous = Object.hasOwn(base, key) ? base[key] : undefined;
      return [
        key,
        Object.hasOwn(generated, key) &&
        !replacesDefinition(next) &&
        Predicate.isObject(previous) &&
        Predicate.isObject(value) &&
        !isReference(previous) &&
        !isReference(value)
          ? merge(previous, value, next)
          : value,
      ];
    }),
  );
}

export function mergeSpecs(
  format: string,
  generated: ApiSpec | undefined,
  base: ApiSpec | undefined,
): ApiSpec {
  if (generated === undefined) {
    if (base !== undefined) {
      return base;
    }
    throw new Error(`Application declares nothing that can produce ${format}`);
  }
  return base === undefined ? generated : merge(base, generated, []);
}
