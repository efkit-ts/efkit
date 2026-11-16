import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { EventBus } from "@effex/events";
import type { HttpRouteDefinition } from "../types/http.js";
import type { HttpEventContext } from "../types/context.js";

export function registerHandlers(
  router: HttpRouter.HttpRouter,
  bus: EventBus,
  routes: readonly HttpRouteDefinition[],
) {
  return router.addAll(
    routes.map((route) =>
      HttpRouter.route(route.method, route.path, (request) =>
        Effect.gen(function* () {
          const params = yield* HttpRouter.params;
          const query = yield* HttpServerRequest.ParsedSearchParams;
          const result = yield* bus.dispatchContextEffect<HttpEventContext>(
            route.event,
            (store) => ({
              event: request,
              request,
              params,
              query,
              headers: request.headers,
              store,
              result: undefined,
            }),
          );
          if (!HttpServerResponse.isHttpServerResponse(result))
            return yield* Effect.fail(
              new TypeError(`${route.method} ${route.path} must return an HttpServerResponse`),
            );
          return result;
        }),
      ),
    ),
  );
}
