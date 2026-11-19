import type { EventLifecycle } from "@effex/events";

export const HttpRouteLifecycle = Object.freeze({
  before: Object.freeze(["guard", "validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
