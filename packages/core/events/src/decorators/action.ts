import type * as Schema from "effect/Schema";
import { SetMetadata } from "@efkit/core/extension";
import { eventMetadata, On } from "@efkit/event-bus";
import type { HandlerClass } from "../types/events.js";
import { actionTag } from "../events/action-tag.js";

/**
 * Makes a handler the server side of a message class made with `Schema.TaggedClass`: `handle()`
 * runs as the event named by the class's tag, and `UseDispatcher` decodes the input into an
 * instance of the class as `context.payload`.
 */
export function Action(message: Schema.Constraint): (target: HandlerClass) => void {
  const on = On(actionTag(message));
  const declare = SetMetadata(eventMetadata.action, message);
  return (target) => {
    on(target);
    declare(target);
  };
}
