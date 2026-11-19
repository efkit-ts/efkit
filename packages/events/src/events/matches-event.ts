import type { EventMatcher, EventPredicate } from "../types/events.js";

export function matchesEvent(matcher: EventMatcher): EventPredicate {
  if (matcher.kind === "text") {
    const text = matcher.text;
    return (value) => typeof value === "string" && value === text;
  }
  if (matcher.kind === "eventName") {
    const eventName = matcher.eventName;
    return (value) =>
      typeof value === "object" &&
      value !== null &&
      "eventName" in value &&
      value.eventName === eventName;
  }
  const predicate = matcher.predicate.bind(matcher);
  return (value) => {
    const result = predicate(value);
    if (typeof result !== "boolean") {
      throw new TypeError("Event filter must return a boolean");
    }
    return result;
  };
}
