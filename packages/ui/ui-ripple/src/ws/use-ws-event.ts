import type { WsChannelEvents, WsHandler, WsService } from "@efkit/ui/ws";
import { useWsSubscription } from "./use-ws-subscription.js";

/** Subscribes `handler` to one exact event name while the component is mounted. */
export function useWsEvent<Events extends WsChannelEvents = WsChannelEvents>(
  token: WsService<Events>,
  name: keyof Events & string,
  handler: WsHandler,
): void {
  useWsSubscription(token, name, handler);
}
