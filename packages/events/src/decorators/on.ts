import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { registrationOrder } from "../events/registration-order.js";
import type { Class } from "@effex/core/contracts";
import type { EventMatcher, EventOrder, EventPredicate, HandlerClass } from "../types/events.js";
import type { HttpMethod, HttpRouter } from "effect/http";

function isPredicate(value: Function): value is EventPredicate {
  if (value.prototype !== undefined) {
    return false;
  }
  try {
    Reflect.construct(Object, [], value);
    return false;
  } catch (error) {
    if (error instanceof TypeError) {
      return true;
    }
    throw error;
  }
}

type EventDeclaration =
  | Class<object>
  | symbol
  | string
  | EventPredicate
  | { readonly eventName: string }
  | { readonly filter: EventPredicate }
  | { readonly method: HttpMethod.HttpMethod; readonly path: HttpRouter.PathInput };

function isCallable(value: unknown): value is EventPredicate {
  return typeof value === "function";
}

function objectMatcher(value: object): EventMatcher {
  if ("eventName" in value && typeof value.eventName === "string") {
    return { kind: "eventName", eventName: value.eventName };
  }
  if ("filter" in value && isCallable(value.filter)) {
    return { kind: "predicate", predicate: value.filter };
  }
  throw new TypeError("Invalid event matcher");
}

function matcherFor(event: EventDeclaration): EventMatcher | undefined {
  if (typeof event === "string") {
    return { kind: "text", text: event };
  }
  if (typeof event === "function" && isPredicate(event)) {
    return { kind: "predicate", predicate: event };
  }
  if (typeof event === "object" && event !== null) {
    return objectMatcher(event);
  }
  if (typeof event !== "function" && typeof event !== "symbol") {
    throw new TypeError("Invalid event declaration");
  }
  return undefined;
}

export function On(event: EventDeclaration, options: EventOrder = {}) {
  const order = registrationOrder(options);
  const route =
    typeof event === "object" && event !== null && "method" in event && "path" in event
      ? Object.freeze({
          method: event.method,
          path: event.path,
          event: Symbol(`http:${event.method} ${event.path}`),
        })
      : undefined;
  const matcher = route ? undefined : matcherFor(event);
  const key = route?.event ?? (matcher ? Symbol("events:matcher") : event);
  if (typeof key !== "function" && typeof key !== "symbol") {
    throw new TypeError("Invalid event declaration");
  }
  const set = SetMetadata(eventMetadata.event, key);
  return (target: HandlerClass): void => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    set(target);
    SetMetadata(eventMetadata.order, order)(target);
    if (matcher) {
      SetMetadata(eventMetadata.matcher, matcher)(target);
    } else if (route) {
      SetMetadata(eventMetadata.route, route)(target);
    }
  };
}
