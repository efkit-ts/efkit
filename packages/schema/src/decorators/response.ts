import { metadata } from "@effex/core/extension";
import { Schema } from "effect";
import { schemaMetadata } from "../metadata/metadata-keys.js";
import type { Class } from "@effex/core/contracts";
import type { ResponseOptions, ResponseStatus } from "../types/schema.js";

export function Response(status: ResponseStatus, options: ResponseOptions) {
  if (!/^(?:[1-5]\d{2}|[1-5]XX|default)$/.test(String(status))) {
    throw new TypeError("Response status must be an HTTP status, status range or default");
  }
  if (!options || typeof options.description !== "string") {
    throw new TypeError("Response requires a description");
  }
  if (options.model !== undefined && !Schema.isSchema(options.model)) {
    throw new TypeError("Response model must be an Effect schema");
  }
  if (options.contentType !== undefined && (!options.model || !options.contentType.trim())) {
    throw new TypeError("Response contentType requires a model and a nonempty media type");
  }
  const definition = Object.freeze({
    ...options,
    status,
    ...(options.model ? { contentType: options.contentType ?? "application/json" } : {}),
  });
  return (target: Class): void => {
    if (metadata.get(schemaMetadata.responses, target)?.some((item) => item.status === status)) {
      throw new Error(`Response already declared for status ${status}`);
    }
    metadata.add(schemaMetadata.responses, target, definition, true);
  };
}
