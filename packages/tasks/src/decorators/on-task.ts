import type { EventOrder, HandlerClass } from "@effex/events";
import { SetMetadata } from "@effex/core/extension";
import { On } from "@effex/events";
import { isTaskName } from "../lib/task-name.js";
import { taskMetadata } from "../metadata/keys.js";

/** Declares the handler of one task of the registry. Give the same class `@Payload(Model)` for its schema. */
export function OnTask(name: string, options: EventOrder = {}) {
  if (!isTaskName(name)) {
    throw new TypeError(
      `@OnTask expects a name of letters, digits, "_", "." and "-", without a colon or wildcard: ${String(name)}`,
    );
  }
  return (target: HandlerClass): void => {
    On(`task:${name}`, options)(target);
    SetMetadata(taskMetadata.task, name)(target);
  };
}
