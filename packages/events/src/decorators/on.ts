import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { registrationOrder } from "../events/registration-order.js";
import { isPattern, parseEventPattern } from "../events/event-pattern.js";
import type { EventKey, EventOrder, HandlerClass } from "../types/events.js";
import type { HttpMethod, HttpRouter } from "effect/http";

/**
 * The public event declaration is one string: an exact event name, or a
 * pattern when any segment carries `{name}` or `*`. Identity is
 * `${namespace}:${event}` (HTTP `get:/users/{user_id}`, CLI `command:<name>`,
 * gRPC `${package}:${service}.${rpc}`, errors `error:<name>`).
 */
export type EventDeclaration = string;

/**
 * Internal seam for transports that own their own routing identity (HTTP
 * request dispatch, CLI commands, gRPC methods): registers under an explicit
 * symbol key. Not part of the public string-only `@On` surface.
 */
export function declareTransportEvent(
  event: symbol,
  options: EventOrder = {},
): (target: HandlerClass) => void {
  const order = registrationOrder(options);
  const set = SetMetadata(eventMetadata.event, event);
  return (target: HandlerClass) => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    set(target);
    SetMetadata(eventMetadata.order, order)(target);
  };
}

/**
 * Internal seam for route-style transports (HTTP methods): registers under a
 * symbol whose identity is `${method}:${path}` (e.g. `get:/users/{user_id}`),
 * with the route metadata the HTTP adapter reads back at registration.
 */
export function declareRouteEvent(route: {
  readonly method: HttpMethod.HttpMethod;
  readonly path: HttpRouter.PathInput;
}): (target: HandlerClass) => void {
  const definition = {
    method: route.method,
    path: route.path,
    event: Symbol(`${route.method}:${String(route.path)}`),
  };
  const setEvent = SetMetadata(eventMetadata.event, definition.event);
  const setRoute = SetMetadata(eventMetadata.route, definition);
  return (target: HandlerClass) => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    setEvent(target);
    setRoute(target);
  };
}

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
