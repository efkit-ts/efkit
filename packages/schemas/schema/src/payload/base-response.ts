import type { Class } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import type { DeclaredResponse } from "../types/schema.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

/**
 * `@BaseResponse({ model, status, contentType })` declares one response on a
 * handler or a module: its model and the metadata that says when a transport
 * selects it and how it writes it. It describes the response only; a transport
 * validates, encodes or serializes the result.
 */
export function BaseResponse(definition: DeclaredResponse): (target: Class) => void {
  if (typeof definition !== "object" || definition === null || !("model" in definition)) {
    throw new TypeError("Response declaration requires a model");
  }
  const { status, contentType } = definition;
  if (status !== undefined && (!Number.isInteger(status) || status < 100 || status > 599)) {
    throw new TypeError("Response status must be an HTTP status code");
  }
  if (contentType !== undefined && (typeof contentType !== "string" || contentType === "")) {
    throw new TypeError("Response content type must be a non-empty media type");
  }
  const declared = Object.freeze({ ...definition });
  return (target: Class): void => {
    if (
      metadata
        .get(schemaMetadata.responses, target)
        ?.some((item) => item.status === declared.status)
    ) {
      throw new Error(
        declared.status === undefined
          ? "Response already declared"
          : `Response already declared for status ${declared.status}`,
      );
    }
    metadata.add(schemaMetadata.responses, target, declared, true);
  };
}
