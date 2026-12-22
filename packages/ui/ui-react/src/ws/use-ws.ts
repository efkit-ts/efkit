import type { WsState } from "@efkit/ui/ws";
import { createStore } from "@efkit/ui/store";
import { WsService, WsStore } from "@efkit/ui/ws";
import { useEffect } from "react";
import { useService } from "../services/use-service.js";
import { useStore } from "../services/use-store.js";

const idleStore = createStore<WsState>({
  status: "idle",
  socketId: null,
  retryAttempt: 0,
  nextRetryAt: null,
  lastClose: null,
  error: null,
});

/** What `useWs` returns: the followed connection state and the service's actions. */
export interface UseWsResult {
  readonly state: WsState;
  connect(this: void): void;
  close(this: void): Promise<void>;
}

/** Follows the page's WebSocket state and connects on mount. */
export function useWs(): UseWsResult {
  const service = useService(WsService);
  const store = useService(WsStore);
  const state = useStore(store ?? idleStore);
  useEffect(() => {
    service?.connect();
  }, [service]);
  return {
    state,
    connect: () => service?.connect(),
    close: () => service?.close() ?? Promise.resolve(),
  };
}
