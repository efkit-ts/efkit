import type { EventLifecycle } from "@efkit/events";

export const eventLifecycle = {
  before: ["guard"],
  after: ["filter"],
} as const satisfies EventLifecycle;
