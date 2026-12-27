import type { WsHandler, WsService } from "@efkit/ui/ws";
import { LitUiEnvironment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Runs `handler` for events matching `pattern` while the component is mounted. */
export function useWsSubscription(token: WsService, pattern: string, handler: WsHandler): void {
  const service = useService(token);
  const environment = LitUiEnvironment.get();
  const latest = hookRuntime.useRef(handler);
  latest.current = handler;
  hookRuntime.useEffect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(pattern, (event) => {
      runEventHandler(environment, () => latest.current(event), controller.signal);
    });
    service.connect();
    return () => {
      controller.abort();
      off();
    };
  }, [service, pattern, environment]);
}
