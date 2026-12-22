import type { Environment } from "@efkit/ui-platform-ripple/environment";
import type { SseHandler } from "@efkit/ui/sse";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/environment";
import { SseService } from "@efkit/ui/sse";
import { effect } from "ripple";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Subscribes to a server-sent event while the component is mounted. */
export function useSseEvent(name: string, handler: SseHandler): void {
  const service = useService(SseService);
  const environment = RippleUiEnvironment.get() as Environment | undefined;
  effect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(name, (event) => {
      runEventHandler(environment, () => handler(event), controller.signal);
    });
    return () => {
      controller.abort();
      off();
    };
  });
}
