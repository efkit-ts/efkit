import type { WsEvent, WsHandler, WsService } from "@efkit/ui/ws";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { EventSubscriptionController } from "../services/event-subscription-controller.js";
import { useService } from "../services/use-service.js";

/** Runs `handler` for events matching `pattern` while the component is mounted. */
export function useWsSubscription(token: WsService, pattern: string, handler: WsHandler): void {
  const service = useService(token);
  const environment = hookRuntime.environment();
  const controller = hookRuntime.controller(() => new EventSubscriptionController<WsEvent>());
  controller.configure(service, pattern, handler, environment, true);
}
