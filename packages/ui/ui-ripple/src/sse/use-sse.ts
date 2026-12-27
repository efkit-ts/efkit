import type { SseChannelEvents, SseService, SseStatus } from "@efkit/ui/sse";
import type { Tracked } from "ripple";
import { createStore } from "@efkit/ui/store";
import { useService } from "../services/use-service.js";
import { useStore } from "../services/use-store.js";

const idleStore = createStore<SseStatus>("idle");

/** The current SSE connection status and its controls. */
export interface UseSseResult {
  readonly status: Tracked<SseStatus>;
  connect(this: void): void;
  close(this: void): void;
}

/** Follows the selected SSE client without opening its connection. */
export function useSse<Events extends SseChannelEvents = SseChannelEvents>(
  token: SseService<Events>,
): UseSseResult {
  const service = useService(token);
  const status = useStore(useService(token.store) ?? idleStore);
  return {
    status,
    connect: () => service?.connect(),
    close: () => service?.close(),
  };
}
