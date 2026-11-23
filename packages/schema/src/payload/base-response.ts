import { metadata } from "@effex/core/extension";
import { Schema } from "effect";
import { schemaMetadata } from "../metadata/metadata-keys.js";
import type { Class } from "@effex/core/contracts";

/**
 * Base response declaration: `Response(status, Model)` — what a handler
 * returns and the status it maps to. Pure data; transport subpaths build
 * their runtime `Response` decorator from this base plus their own
 * serialization middleware. Documentation belongs to `Operation`.
 */
export function BaseResponse(status: number, model: Schema.Constraint) {
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new TypeError("Response status must be an HTTP status code");
  }
  if (!Schema.isSchema(model)) {
    throw new TypeError("Response model must be an Effect schema");
  }
  const definition = Object.freeze({ status, model });
  return (target: Class): void => {
    if (metadata.get(schemaMetadata.responses, target)?.some((item) => item.status === status)) {
      throw new Error(`Response already declared for status ${status}`);
    }
    metadata.add(schemaMetadata.responses, target, definition, true);
  };
}
