import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { registrationOrder } from "../events/registration-order.js";
import { isPattern } from "../events/is-pattern.js";
import { parseEventPattern } from "../events/parse-event-pattern.js";
import type { EventKey, EventOrder, HandlerClass } from "../types/events.js";

/**
 * The public event declaration is one string: an exact event name, or a
 * pattern when any segment carries `{name}` or `*`. Identity is
 * `${namespace}:${event}` (HTTP `get:/users/{user_id}`, CLI `command:<name>`,
 * gRPC `${package}:${service}.${rpc}`, errors `error:<name>`).
 */
export type EventDeclaration = string;

export function On(event: EventDeclaration, options: EventOrder = {}) {
  const order = registrationOrder(options);
  if (typeof event !== "string" || event === "") {
    throw new TypeError("@On expects a non-empty event name string");
  }
  const pattern = isPattern(event) ? parseEventPattern(event) : undefined;
  const matcher = pattern
    ? ({ kind: "pattern", pattern } as const)
    : ({ kind: "text", text: event } as const);
  // Every declaration gets a unique identity; the symbol description carries
  // the declared name so `metadata.eventName` stays the routed identity.
  const key: EventKey = pattern ? Symbol(pattern.source) : Symbol(event);
  const set = SetMetadata(eventMetadata.event, key);
  return (target: HandlerClass): void => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    set(target);
    SetMetadata(eventMetadata.order, order)(target);
    SetMetadata(eventMetadata.matcher, matcher)(target);
  };
}
