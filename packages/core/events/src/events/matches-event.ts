import type { EventMatcher, EventPredicate } from "../types/events.js";

export function matchesEvent(matcher: EventMatcher): EventPredicate {
  if (matcher.kind === "text") {
    const text = matcher.text;
    return (value) => typeof value === "string" && value === text;
  }
  // Pattern candidates route through the compiled pattern tier; the ordered
  // predicate scan never sees them, so reaching this branch is a wiring bug.
  return () => {
    throw new Error("Pattern matchers must be selected through the pattern tier");
  };
}
