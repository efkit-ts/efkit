import type { EventErrorContext } from "@effex/events";
import { OnError } from "@effex/events";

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
