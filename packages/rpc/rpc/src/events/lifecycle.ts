import type { EventLifecycle } from "@efkit/events";

export const RpcLifecycle = Object.freeze({
  before: Object.freeze(["guard", "validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
