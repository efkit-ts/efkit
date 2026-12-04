import type { EventLifecycle } from "@efkit/events";

/**
 * The outbound lifecycle every client call runs: `auth -> envelope -> handle -> result`.
 * Middleware hooks a stage with `@OnStage(ClientLifecycle, "auth")` and rewrites `context.request`
 * before `handle` sends it, or `context.result` after.
 */
export const ClientLifecycle = Object.freeze({
  before: Object.freeze(["auth", "envelope"] as const),
  after: Object.freeze(["result"] as const),
}) satisfies EventLifecycle;
