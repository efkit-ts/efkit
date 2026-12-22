import type { SseStatus } from "@efkit/ui/sse";
import type { Tracked } from "ripple";
import { SseService, SseStore } from "@efkit/ui/sse";
import { createStore } from "@efkit/ui/store";
import { useService } from "../services/use-service.js";
import { useStore } from "../services/use-store.js";

const idleStore = createStore<SseStatus>("idle");

/** The tracked SSE connection status and its controls. */
export interface UseSseResult {
  readonly status: Tracked<SseStatus>;
  connect(this: void): void;
  close(this: void): void;
}

/** Follows the page's SSE connection without opening it. */
export function useSse(): UseSseResult {
  const service = useService(SseService);
  const status = useStore(useService(SseStore) ?? idleStore);
  return {
    status,
    connect: () => service?.connect(),
    close: () => service?.close(),
  };
}
