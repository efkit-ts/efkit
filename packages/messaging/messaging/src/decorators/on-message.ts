import type { EventOrder } from "@efkit/events";
import { On } from "@efkit/events";

export function OnMessage(name: string, options: EventOrder = {}) {
  if (typeof name !== "string" || name === "") {
    throw new TypeError("@OnMessage expects a non-empty event name string");
  }
  return On(`messaging:${name}`, options);
}
