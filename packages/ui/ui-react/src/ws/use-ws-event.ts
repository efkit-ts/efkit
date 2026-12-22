import type { WsHandler } from "@efkit/ui/ws";
import { useWsSubscription } from "./use-ws-subscription.js";

/** Subscribes `handler` to one event name while the component is mounted. */
export function useWsEvent(name: string, handler: WsHandler): void {
  useWsSubscription(name, handler);
}
