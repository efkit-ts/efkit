import type { EventLifecycle } from "@efkit/events";

/**
 * The one HTTP lifecycle. Routes compile
 * `request -> guard -> validate -> handle -> result -> response`:
 * request-wide hooks concat ahead of the route stages, and the response
 * validation closes behind the result. The request envelope event (which
 * serves endpoints and the router's miss path) compiles the same stages with
 * `handle` as the request dispatch.
 */
export const HttpRequestLifecycle = Object.freeze({
  before: Object.freeze(["request", "guard", "validate"] as const),
  after: Object.freeze(["result", "response"] as const),
}) satisfies EventLifecycle;
