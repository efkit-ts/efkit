import type { EventLifecycle } from "../types/events.js";

export const DispatcherLifecycle = Object.freeze({
  before: Object.freeze(["validate"] as const),
  after: Object.freeze([] as const),
}) satisfies EventLifecycle;
