import type { HttpPayloadOptions } from "@effex/http";
import { applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { HttpMiddlewareId, HttpPayloadMiddleware } from "@effex/http";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload({ body, path, query, header })` — keyed schemas parsed by the HTTP payload middleware. */
export function Payload<const P extends HttpPayloadOptions>(options: P) {
  return applyDecorators(
    BasePayload(options),
    UseMiddleware(HttpPayloadMiddleware, options, { id: HttpMiddlewareId.payload }),
  );
}
