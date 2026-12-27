import type { SseHandler, SseService } from "@efkit/ui/sse";
import { SseEventController } from "./sse-event-controller.js";

/** A method decorator that subscribes the method to a server-sent event while connected. */
export function useSseEvent(token: SseService, name: string) {
  return (handler: Function, context: ClassMethodDecoratorContext): void => {
    if (context.kind !== "method" || context.static || context.private) {
      throw new Error("Efkit event decorators can only decorate instance methods");
    }
    context.addInitializer(function (this: unknown) {
      const bound = handler.bind(this) as unknown as SseHandler;
      new SseEventController(this as never, token, name, bound);
    });
  };
}
