import { UseMiddleware } from "@effex/events";
import { HttpPayloadMiddleware } from "../middleware/payload.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import type { ServiceClass } from "@effex/core/contracts";
import type { HttpEventHandler } from "../types/http.js";
import type { HttpPayloadOptions } from "../types/payload.js";

export function Payload<const P extends HttpPayloadOptions>(
  options: P,
): (target: ServiceClass<HttpEventHandler>) => void {
  return UseMiddleware(HttpPayloadMiddleware, options, { id: HttpMiddlewareId.payload });
}
