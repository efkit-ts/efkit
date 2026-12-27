import type { WsService, WsState } from "@efkit/ui/ws";
import type { WsClient } from "@efkit/ui/ws";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { createStore } from "@efkit/ui/store";
import { ConnectController } from "../services/connect-controller.js";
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

/** Follows the selected WebSocket client's state and connects on mount. */
export function useWs(token: WsService): UseWsResult {
  const service = useService(token);
  const store = useService(token.store);
  const state = useStore(store ?? idleStore);
  const connect = hookRuntime.controller(() => new ConnectController<WsClient | undefined>());
  connect.configure(service, (active) => {
    active?.connect();
  });
  return {
    state,
    connect: () => service?.connect(),
    close: () => service?.close() ?? Promise.resolve(),
  };
}
