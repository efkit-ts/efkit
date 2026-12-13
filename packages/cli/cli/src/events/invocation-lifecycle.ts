import type { EventLifecycle } from "@efkit/events";

export const CliInvocationLifecycle = Object.freeze({
  before: Object.freeze(["command"] as const),
  after: Object.freeze(["out"] as const),
}) satisfies EventLifecycle;
