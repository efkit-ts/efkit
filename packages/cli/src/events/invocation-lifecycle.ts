import type { EventLifecycle } from "@effex/events";

export const CliInvocationLifecycle = Object.freeze({
  before: Object.freeze(["command"] as const),
  after: Object.freeze(["out"] as const),
}) satisfies EventLifecycle;
