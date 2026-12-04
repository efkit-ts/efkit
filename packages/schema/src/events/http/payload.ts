import type { HttpPayloadOptions } from "@efkit/http";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { HttpMiddlewareId, HttpPayloadMiddleware } from "@efkit/http";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload({ body, path, query, header })` — keyed schemas parsed by the HTTP payload middleware. */
export function Payload<const P extends HttpPayloadOptions>(options: P) {
  return applyDecorators(
    BasePayload(options),
    UseMiddleware(HttpPayloadMiddleware, options, { id: HttpMiddlewareId.payload }),
  );
}
