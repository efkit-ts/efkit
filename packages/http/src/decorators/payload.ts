import { UseMiddleware } from "@effex/events";
import { HttpPayloadMiddleware } from "../middleware/payload.js";
import type { ServiceClass } from "@effex/core/contracts";
import type { EventHandler } from "@effex/events";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";

export function Payload<const P extends HttpPayloadOptions>(
  options: P,
): (target: ServiceClass<EventHandler<HttpEventContext>>) => void {
  return UseMiddleware(HttpPayloadMiddleware, options);
}
