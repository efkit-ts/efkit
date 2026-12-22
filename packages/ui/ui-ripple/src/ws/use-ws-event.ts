import type { WsHandler, WsService } from "@efkit/ui/ws";
import { useWsSubscription } from "./use-ws-subscription.js";

/** Subscribes `handler` to one event name while the component is mounted. */
export function useWsEvent(token: WsService, name: string, handler: WsHandler): void {
  useWsSubscription(token, name, handler);
}
