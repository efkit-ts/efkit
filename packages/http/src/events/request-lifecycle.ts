import type { EventLifecycle } from "@effex/events";

export const HttpRequestLifecycle: EventLifecycle = Object.freeze({
  before: Object.freeze(["validate", "guard"]),
  after: Object.freeze(["response"]),
  scope: "handlers",
});
