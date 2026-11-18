import type { EventMatcher } from "../types/events.js";

export function matchesEvent(matcher: EventMatcher, value: unknown): boolean {
  if (matcher.kind === "text") {
    return typeof value === "string" && value === matcher.text;
  }
  if (matcher.kind === "eventName") {
    return (
      typeof value === "object" &&
      value !== null &&
      "eventName" in value &&
      value.eventName === matcher.eventName
    );
  }
  const result = matcher.predicate(value);
  if (typeof result !== "boolean") {
    throw new TypeError("Event filter must return a boolean");
  }
  return result;
}
