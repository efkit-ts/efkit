import type { EventLifecycle } from "../types/events.js";

export const MessageLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
