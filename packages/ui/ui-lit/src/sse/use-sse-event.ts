import type { SseHandler, SseService } from "@efkit/ui/sse";
import { LitUiEnvironment } from "@efkit/ui-platform-lit/environment";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Subscribes to a server-sent event while the component is mounted. */
export function useSseEvent(token: SseService, name: string, handler: SseHandler): void {
  const service = useService(token);
  const environment = LitUiEnvironment.get();
  const latest = hookRuntime.useRef(handler);
  hookRuntime.useEffect(() => {
    latest.current = handler;
  }, [handler]);
  hookRuntime.useEffect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(name, (event) => {
      runEventHandler(environment, () => latest.current(event), controller.signal);
    });
    return () => {
      controller.abort();
      off();
    };
  }, [service, name, environment]);
}
