import type { EventLifecycle } from "@efkit/events";

/**
 * One notified change handler: `match` runs once its change set matched the
 * handler's event and before the handler, `notified` after the handler returned.
 */
export const ChangeLifecycle = Object.freeze({
  before: Object.freeze(["match"] as const),
  after: Object.freeze(["notified"] as const),
}) satisfies EventLifecycle;
