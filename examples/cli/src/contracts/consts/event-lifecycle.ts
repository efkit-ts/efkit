import type { EventLifecycle } from "@effex/events";

export const eventLifecycle = {
  before: ["guard"],
  after: ["filter"],
} as const satisfies EventLifecycle;
