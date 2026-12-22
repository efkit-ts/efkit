import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { WsHandler } from "@efkit/ui/ws";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";
import { WsService } from "@efkit/ui/ws";
import { effect, track, untrack } from "ripple";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Runs `handler` for events matching `pattern` while the component is mounted. */
export function useWsSubscription(pattern: string, handler: WsHandler): void {
  const service = useService(WsService);
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  const latest = track<WsHandler>(undefined as unknown as WsHandler);
  latest.value = handler;
  effect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(pattern, (event) => {
      const current = untrack(() => latest.value);
      runEventHandler(environment, () => current(event), controller.signal);
    });
    service.connect();
    return () => {
      controller.abort();
      off();
    };
  });
}
