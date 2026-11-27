import type { EventOrder } from "@effex/events";
import { On } from "@effex/events";

export function OnMessage(name: string, options: EventOrder = {}) {
  if (typeof name !== "string" || name === "") {
    throw new TypeError("@OnMessage expects a non-empty event name string");
  }
  return On(`messaging:${name}`, options);
}
