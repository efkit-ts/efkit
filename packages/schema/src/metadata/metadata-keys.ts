import { documentation } from "@effex/core";
import { createToken } from "@effex/core/extension";
import type { ResponseDefinition } from "../types/schema.js";

export const schemaMetadata = Object.freeze({
  // Operation documentation is core-hosted: CLI help and OpenAPI generation
  // share the token identity without any transport depending on schema.
  operation: documentation.operation,
  responses: createToken<readonly ResponseDefinition[]>("schema:responses"),
  payload: createToken<unknown>("schema:payload"),
});
