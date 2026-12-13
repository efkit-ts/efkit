import type { HandlerClass } from "@efkit/events";
import { metadata } from "@efkit/core/extension";
import type { ChangeEvent } from "../types/events.js";
import { isChangeEvent } from "../lib/is-change-event.js";
import { changeMetadata } from "../metadata/declarations.js";

/**
 * Subscribes a `ChangeHandler` to one change event. Stack it to subscribe to
 * several: each event that matched runs `handle` on its own.
 *
 * @example
 * @OnChange(UserEmailChanged)
 * class EmailChanged implements ChangeHandler<User> {
 *   handle(context: ChangeContext<User>) {}
 * }
 */
export function OnChange<T>(event: ChangeEvent<T>) {
  if (!isChangeEvent(event)) {
    throw new TypeError("@OnChange expects a change event from createChangeEvent");
  }
  return (target: HandlerClass): void => {
    if (metadata.has(changeMetadata.allOf, target)) {
      throw new TypeError(
        `${target.name} declares @OnAllOf: a handler reacts to change events or to all of them, not both`,
      );
    }
    const declared = metadata.get(changeMetadata.events, target) ?? [];
    if (declared.some((item) => item.id === event.id)) {
      throw new TypeError(`${target.name} already declares the change event ${event.name}`);
    }
    metadata.add(changeMetadata.events, target, event, true);
  };
}
