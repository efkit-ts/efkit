import type { WsChannelEvents, WsHandler, WsService } from "@efkit/ui/ws";
import { useEffect } from "react";
import { useChannelEvents } from "../channel/use-channel-events.js";
import { useService } from "../services/use-service.js";

/** Runs `handler` for one exact event name while the component is mounted. */
export function useWsSubscription<Events extends WsChannelEvents = WsChannelEvents>(
  token: WsService<Events>,
  name: keyof Events & string,
  handler: WsHandler,
): void {
  const service = useService(token);
  useChannelEvents(token.channel, name as never, handler as never);
  useEffect(() => {
    service?.connect();
  }, [service]);
}
