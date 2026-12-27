import type { WsHandler, WsService } from "@efkit/ui/ws";
import { useWsSubscription } from "./use-ws-subscription.js";

/** Subscribes `handler` to events matching `pattern` while the component is mounted. */
export function useWsEvents(token: WsService, pattern: string, handler: WsHandler): void {
  useWsSubscription(token, pattern, handler);
}
