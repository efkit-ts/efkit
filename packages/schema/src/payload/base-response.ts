import type { Class } from "@effex/core/contracts";
import { metadata } from "@effex/core/extension";
import { Schema } from "effect";
import type { DeclaredResponse } from "../types/schema.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

function declare(definition: DeclaredResponse) {
  return (target: Class): void => {
    if (
      metadata
        .get(schemaMetadata.responses, target)
        ?.some((item) => item.status === definition.status)
    ) {
      throw new Error(
        definition.status === undefined
          ? "Response already declared"
          : `Response already declared for status ${definition.status}`,
      );
    }
    metadata.add(schemaMetadata.responses, target, Object.freeze(definition), true);
  };
}

/**
 * Declares a response model, optionally with an HTTP status.
 */
export function BaseResponse(model: unknown): (target: Class) => void;
export function BaseResponse(status: number, model: Schema.Constraint): (target: Class) => void;
export function BaseResponse(statusOrModel: unknown, model?: Schema.Constraint) {
  if (arguments.length === 2) {
    if (
      typeof statusOrModel !== "number" ||
      !Number.isInteger(statusOrModel) ||
      statusOrModel < 100 ||
      statusOrModel > 599
    ) {
      throw new TypeError("Response status must be an HTTP status code");
    }
    if (!Schema.isSchema(model)) {
      throw new TypeError("Response model must be an Effect schema");
    }
    return declare({ status: statusOrModel, model });
  }
  if (statusOrModel === undefined || statusOrModel === null) {
    throw new TypeError("Response model is required");
  }
  return declare({ model: statusOrModel });
}
