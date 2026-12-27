import type { ChannelAllEvents, ChannelHook, ChannelToken } from "@efkit/ui/channel";
import { useChannelEvents } from "./use-channel-events.js";

/** Binds a channel token to a Ripple hook that subscribes handlers to its events. */
export function createChannelHook<Events>(token: ChannelToken<Events>): ChannelHook<Events> {
  function useChannelEventsForToken(
    type: (keyof Events & string) | ChannelAllEvents,
    handler: (value: never) => unknown,
  ): void {
    useChannelEvents(token, type, handler);
  }
  return useChannelEventsForToken as ChannelHook<Events>;
}
