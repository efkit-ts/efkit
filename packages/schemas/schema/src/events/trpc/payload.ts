import * as Schema from "effect/Schema";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload(Model)` — the tRPC adapter decodes the input with the Effect schema into `context.payload`. */
export function Payload(model: Schema.Constraint) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("tRPC payload must be an Effect schema");
  }
  return BasePayload(model);
}
