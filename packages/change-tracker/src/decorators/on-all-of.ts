import type { HandlerClass } from "@efkit/events";
import { metadata } from "@efkit/core/extension";
import type { ChangeEvent } from "../types/events.js";
import { isChangeEvent } from "../lib/is-change-event.js";
import { changeMetadata } from "../metadata/declarations.js";

/**
 * Subscribes a `CompositeChangeHandler` to two or more change events. `handle`
 * runs once per notification in which every event matched.
 *
 * @example
 * @OnAllOf(UserEmailChanged, OrderCancelled)
 * class ReviewOrder implements CompositeChangeHandler {
 *   handle(context: CompositeChangeContext) {
 *     context.changes.get(OrderCancelled);
 *   }
 * }
 */
export function OnAllOf(
  first: ChangeEvent<unknown>,
  second: ChangeEvent<unknown>,
  ...rest: readonly ChangeEvent<unknown>[]
) {
  const events = [first, second, ...rest];
  if (events.some((event) => !isChangeEvent(event))) {
    throw new TypeError("@OnAllOf expects change events from createChangeEvent");
  }
  if (new Set(events.map((event) => event.id)).size !== events.length) {
    throw new TypeError("@OnAllOf expects distinct change events");
  }
  return (target: HandlerClass): void => {
    if (metadata.has(changeMetadata.allOf, target)) {
      throw new TypeError(`${target.name} declares @OnAllOf twice`);
    }
    if (metadata.has(changeMetadata.events, target)) {
      throw new TypeError(
        `${target.name} declares @OnChange: a handler reacts to change events or to all of them, not both`,
      );
    }
    metadata.set(changeMetadata.allOf, target, Object.freeze(events));
  };
}
