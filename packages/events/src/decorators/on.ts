import { metadata, SetMetadata } from "@efkit/core/extension";
import type { EventKey, EventOptions, HandlerClass } from "../types/events.js";
import { parseEventPattern } from "../events/parse-event-pattern.js";
import { registrationOrder } from "../events/registration-order.js";
import { toBudget } from "../events/to-budget.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

/** Namespaces are plain identifiers: `chat:room.join`, never `{ns}:x` or `chat.*:x`. */
const namespacePattern = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z_][A-Za-z0-9_-]*)*$/;

/**
 * The public event declaration is one string: an exact event name, or a
 * pattern when the event part carries `{name}` or `*`. Identity is
 * `${namespace}:${event}` (HTTP `get:/users/{user_id}`, CLI `cmd:<name>`,
 * gRPC `${package}:${service}.${rpc}`, errors `error:{code}` with name
 * fallback). Patterns live only in the event part, never the namespace.
 */
export function On(event: string, options: EventOptions = {}) {
  // The budget is declared apart from the order so it never reaches ordering metadata.
  const { timeout: input, ...declared } = options;
  const order = registrationOrder(declared);
  const timeout = input === undefined ? undefined : toBudget(input, "@On timeout");
  if (typeof event !== "string" || event === "") {
    throw new TypeError("@On expects a non-empty event name string");
  }
  const separator = event.indexOf(":");
  if (separator !== -1) {
    const namespace = event.slice(0, separator);
    if (!namespacePattern.test(namespace)) {
      throw new TypeError(`Invalid event namespace in ${event}`);
    }
  }
  const body = event.slice(separator + 1);
  const pattern = !body.includes("/") && /[*{}]/.test(body) ? parseEventPattern(event) : undefined;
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
    if (timeout !== undefined) {
      SetMetadata(eventMetadata.timeout, timeout)(target);
    }
  };
}
