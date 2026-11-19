import type { EventLifecycle } from "@effex/events";

export const HttpRequestLifecycle = Object.freeze({
  before: Object.freeze(["request", "parse"] as const),
  after: Object.freeze(["response"] as const),
}) satisfies EventLifecycle;
