import type { EventErrorContext } from "@efkit/events";
import { OnError } from "@efkit/events";

export function commandErrorHandler() {
  @OnError(Error)
  class CommandErrorHandler {
    handle(context: EventErrorContext) {
      if (context.input instanceof Error) {
        console.error(context.input.message);
      }
    }
  }
  return CommandErrorHandler;
}
