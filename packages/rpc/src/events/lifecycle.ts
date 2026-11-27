import type { EventLifecycle } from "@effex/events";

export const RpcLifecycle = Object.freeze({
  before: Object.freeze(["guard", "validate"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
