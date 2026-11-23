import type { EventKey } from "../types/events.js";

export function eventName(event: EventKey): string {
  if (typeof event === "symbol") {
    // Declarations carry their routed identity as the description
    // (`Symbol("ping")`, `Symbol("get:/users/{user_id}")`).
    return event.description ?? String(event);
  }
  return event.name;
}
