import * as Schema from "effect/Schema";
import { BaseResponse } from "../../payload/base-response.js";

/** `@Response(Model)` — the tRPC adapter encodes the handler result with the Effect schema. */
export function Response(model: Schema.Constraint) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("tRPC response must be an Effect schema");
  }
  return BaseResponse({ model });
}
