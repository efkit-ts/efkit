import * as Schema from "effect/Schema";
import { BaseResponse } from "../../payload/base-response.js";

/** `@Response(Model)` — the JSON-RPC adapter encodes the handler result with the Effect schema. */
export function Response(model: Schema.Constraint) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("JSON-RPC response must be an Effect schema");
  }
  return BaseResponse({ model });
}
