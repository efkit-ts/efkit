import { SetMetadata } from "@efkit/core/extension";
import type { OperationOptions } from "../types/schema.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

export function Operation(options: OperationOptions) {
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    throw new TypeError("Operation options must be an object");
  }
  return SetMetadata(schemaMetadata.operation, Object.freeze({ ...options }));
}
