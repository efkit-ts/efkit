import type { Class } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { schemaMetadata } from "../metadata/metadata-keys.js";

/**
 * Base payload declaration: pure data describing what a handler accepts.
 * Transport subpaths (`@efkit/schema/http`, ...) build their `Payload`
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
    if (metadata.has(schemaMetadata.payload, target)) {
      throw new Error(`${target.name} already has a payload declaration`);
    }
    metadata.set(schemaMetadata.payload, target, value);
  };
}

function isSchemaLike(value: object): boolean {
  return typeof (value as { ast?: unknown }).ast === "object";
}
