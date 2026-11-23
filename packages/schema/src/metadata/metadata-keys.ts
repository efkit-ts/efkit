import { createToken } from "@effex/core/extension";
import type { OperationOptions, ResponseDefinition } from "../types/schema.js";

export const schemaMetadata = Object.freeze({
  operation: createToken<OperationOptions>("schema:operation"),
  responses: createToken<readonly ResponseDefinition[]>("schema:responses"),
  payload: createToken<unknown>("schema:payload"),
});
