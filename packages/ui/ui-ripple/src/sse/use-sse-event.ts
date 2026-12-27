import type { SseChannelEvents, SseHandler, SseService } from "@efkit/ui/sse";
import { useChannelEvents } from "../channel/use-channel-events.js";

/** Subscribes to one exact server-sent event name while the component is mounted. */
export function useSseEvent<Events extends SseChannelEvents = SseChannelEvents>(
  token: SseService<Events>,
  name: keyof Events & string,
  handler: SseHandler,
): void {
  useChannelEvents(token.channel, name as never, handler as never);
}
