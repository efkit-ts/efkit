import { metadata, SetMetadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";
import type { HandlerClass } from "../types/events.js";
import type { HttpMethod, HttpRouter } from "effect/http";

/**
 * Internal seam for route-style transports (HTTP methods): registers under a
 * symbol whose identity is `${method}:${path}` (e.g. `get:/users/{user_id}`),
 * with the route metadata the HTTP adapter reads back at registration.
 */
export function declareRouteEvent(route: {
  readonly method: HttpMethod.HttpMethod;
  readonly path: HttpRouter.PathInput;
}): (target: HandlerClass) => void {
  const definition = {
    method: route.method,
    path: route.path,
    event: Symbol(`${route.method}:${String(route.path)}`),
  };
  const setEvent = SetMetadata(eventMetadata.event, definition.event);
  const setRoute = SetMetadata(eventMetadata.route, definition);
  return (target: HandlerClass) => {
    if (metadata.has(eventMetadata.event, target)) {
      throw new Error(`${target.name} already has an @On declaration`);
    }
    setEvent(target);
    setRoute(target);
  };
}
