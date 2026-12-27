import type { Environment } from "@efkit/ui-platform-ripple/environment";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";
import { ALL_EVENTS, type ChannelAllEvents, type ChannelService } from "@efkit/ui/channel";
import { effect, track, untrack } from "ripple";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

type ChannelEventType<Events> = (keyof Events & string) | ChannelAllEvents;
type UnknownHandler = (value: never) => unknown;

/** Runs `handler` for one event, or for every event, while the component is mounted. */
export function useChannelEvents<Events>(
  token: ChannelService<Events>,
  type: ChannelEventType<Events>,
  handler: UnknownHandler,
): void {
  const service = useService(token);
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  const latest = track<UnknownHandler>(undefined as unknown as UnknownHandler);
  latest.value = handler;
  effect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const receive = (value: unknown) => {
      const current = untrack(() => latest.value);
      runEventHandler(environment, () => current(value as never), controller.signal);
    };
    const off =
      type === ALL_EVENTS
        ? service.on(ALL_EVENTS, receive)
        : service.on(type as keyof Events & string, receive);
    return () => {
      controller.abort();
      off();
    };
  });
}
