import type { EventLifecycle } from "@efkit/event-bus";

/** The UI HTTP lifecycle: header provider, request envelope, transport, response parsing, result. */
export const UiHttpLifecycle = Object.freeze({
  before: Object.freeze(["auth", "envelope"] as const),
  after: Object.freeze(["response", "result"] as const),
}) satisfies EventLifecycle;
