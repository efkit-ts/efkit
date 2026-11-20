import type { EventLifecycle } from "@effex/events";

export const CommandLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
