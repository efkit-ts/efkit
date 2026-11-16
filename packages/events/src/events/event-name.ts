import type { EventKey } from "../types/events.js";

export function eventName(event: EventKey): string {
  return typeof event === "symbol" ? String(event) : event.name;
}
