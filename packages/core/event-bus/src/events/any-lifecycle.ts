import type { EventLifecycle } from "../types/events.js";

/**
 * Stage target for lifecycle-agnostic middleware: `@OnStage(AnyLifecycle, "before")` runs in every
 * before stage and `"after"` in every after stage of whichever lifecycle the handler runs in.
 */
export const AnyLifecycle = Object.freeze({
  before: Object.freeze(["before"] as const),
  after: Object.freeze(["after"] as const),
}) satisfies EventLifecycle;
