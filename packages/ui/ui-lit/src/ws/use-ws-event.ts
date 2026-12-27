import type { WsHandler, WsService } from "@efkit/ui/ws";
import { WsSubscriptionController } from "./ws-subscription-controller.js";

/** A method decorator that subscribes the method to one WebSocket event while connected. */
export function useWsEvent(token: WsService, name: string) {
  return (handler: Function, context: ClassMethodDecoratorContext): void => {
    if (context.kind !== "method" || context.static || context.private) {
      throw new Error("Efkit event decorators can only decorate instance methods");
    }
    context.addInitializer(function (this: unknown) {
      const bound = handler.bind(this) as unknown as WsHandler;
      new WsSubscriptionController(this as never, token, name, bound);
    });
  };
}
