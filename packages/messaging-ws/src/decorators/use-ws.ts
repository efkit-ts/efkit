import { UseMessaging } from "@effex/messaging";
import type { UseWSOptions } from "../types/ws.js";
import { ws } from "../services/ws.js";

export function UseWS(options: UseWSOptions) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("WebSocket handlers must be an array");
  }
  const { handlers, errorHandlers, defaultErrorHandler } = options;
  return UseMessaging({
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    adapter: ws(options),
  });
}
