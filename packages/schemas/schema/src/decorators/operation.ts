import { SetMetadata } from "@efkit/core/extension";
import type { OperationOptions } from "../types/schema.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

/** `@Operation(metadata)` — documents a handler with fields that do not define its type. */
export function Operation(metadata: OperationOptions) {
  return SetMetadata(schemaMetadata.operation, Object.freeze({ ...metadata }));
}
