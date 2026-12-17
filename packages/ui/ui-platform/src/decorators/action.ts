import type { Schema } from "effect";
import { On } from "@efkit/events";
import type { UiClass } from "../types/ui.js";
import { actionTag } from "../lib/action-tag.js";
import { declareAction } from "./declare-action.js";

/**
 * Makes a handler the server side of an action, a message class made with `Schema.TaggedClass`:
 * `handle()` runs as the event named by the class's tag, in the module that lists the handler in
 * `@UseUi`'s `actions`, with the plain input the browser sent decoded into an instance of the class
 * as `context.payload`.
 */
export function Action(message: Schema.Constraint): (target: UiClass) => void {
  const declare = declareAction(message);
  const on = On(actionTag(message));
  return (target) => {
    on(target as never);
    declare(target);
  };
}
