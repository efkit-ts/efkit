import { applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { Schema } from "effect";
import { BasePayload } from "../../payload/base-payload.js";
import { WsPayloadMiddleware } from "./payload-middleware.js";

/** `@Payload(Model)` — the decoded frame is parsed into `context.payload`. */
export function Payload(model: Schema.Constraint) {
  return applyDecorators(UseMiddleware(WsPayloadMiddleware, { model }), BasePayload(model));
}
