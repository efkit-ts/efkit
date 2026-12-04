import type { EventLifecycle } from "@efkit/events";

/** The lifecycle of every task and schedule handler: `validate`, `handle`, `result`. */
export const TaskLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
