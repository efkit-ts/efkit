import { UseMessaging } from "@effex/messaging";
import type { UseWSOptions } from "../types/ws.js";
import { ws } from "../services/ws.js";

export function UseWS(options: UseWSOptions) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("WebSocket handlers must be an array");
  }
  const { handlers, errorHandlers } = options;
  return UseMessaging({
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    adapter: ws(options),
  });
}
