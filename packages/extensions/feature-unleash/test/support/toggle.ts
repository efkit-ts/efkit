import type { Feature } from "./rollout.js";

/** A feature that is on or off and has no variants. */
export const toggle = (name: string, enabled: boolean): Feature => ({
  name,
  type: "release",
  enabled,
  strategies: [],
});
