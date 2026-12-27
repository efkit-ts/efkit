import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import * as Schema from "effect/Schema";
import { BasePayload } from "../../payload/base-payload.js";
import { MessagingPayloadMiddleware } from "./payload-middleware.js";

/** `@Payload(Model)` — the decoded message is parsed into `context.payload`. */
export function Payload(model: Schema.Constraint) {
  return applyDecorators(BasePayload(model), UseMiddleware(MessagingPayloadMiddleware, { model }));
}
