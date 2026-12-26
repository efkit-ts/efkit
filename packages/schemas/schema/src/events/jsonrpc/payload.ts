import * as Schema from "effect/Schema";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload(Model)` — the JSON-RPC adapter decodes the request `params` with the Effect schema into `context.payload`. */
export function Payload(model: Schema.Constraint) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("JSON-RPC payload must be an Effect schema");
  }
  return BasePayload(model);
}
