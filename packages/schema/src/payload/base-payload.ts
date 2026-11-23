import type { Class } from "@effex/core/contracts";
import { metadata } from "@effex/core/extension";
import { schemaMetadata } from "../metadata/metadata-keys.js";

/**
 * Base payload declaration: pure data describing what a handler accepts.
 * Transport subpaths (`@effex/schema/http`, ...) build their `Payload`
 * decorator from this base plus their own middleware.
 */
export function BasePayload<P>(declaration: P) {
  if (declaration === null || declaration === undefined) {
    throw new TypeError("Payload declaration is required");
  }
  const value =
    typeof declaration === "object" && !isSchemaLike(declaration)
      ? Object.freeze({ ...declaration })
      : declaration;
  return (target: Class): void => {
    // Transports own duplicate-declaration errors; the schema record yields.
    if (!metadata.has(schemaMetadata.payload, target)) {
      metadata.set(schemaMetadata.payload, target, value);
    }
  };
}

function isSchemaLike(value: object): boolean {
  return typeof (value as { ast?: unknown }).ast === "object";
}
