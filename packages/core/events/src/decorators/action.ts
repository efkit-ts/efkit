import type { Schema } from "effect";
import { SetMetadata } from "@efkit/core/extension";
import type { HandlerClass } from "../types/events.js";
import { actionTag } from "../events/action-tag.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { On } from "./on.js";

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
