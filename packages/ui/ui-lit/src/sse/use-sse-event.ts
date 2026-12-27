import type { SseHandler, SseService } from "@efkit/ui/sse";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { EventSubscriptionController } from "../services/event-subscription-controller.js";
import { useService } from "../services/use-service.js";

/** Subscribes to a server-sent event while the component is mounted. */
export function useSseEvent(token: SseService, name: string, handler: SseHandler): void {
  const service = useService(token);
  const environment = hookRuntime.environment();
  const controller = hookRuntime.controller(
    () => new EventSubscriptionController<MessageEvent<string>>(),
  );
  controller.configure(service, name, handler, environment, false);
}
