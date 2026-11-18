import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { httpPayloadInput } from "../payload/input.js";
import type { EventBus } from "@effex/events";
import type { Class, ModuleClass } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpEventContext } from "../types/context.js";

export function registerHandlers(
  router: HttpRouter.HttpRouter,
  bus: EventBus,
  routes: readonly RegisteredHttpRoute[],
  module: ModuleClass,
  parsers: ReadonlyMap<
    Class,
    {
      readonly custom: ReadonlyMap<string, BodyParser>;
      readonly explicit?: BodyParser;
    }
  >,
) {
  return router.addAll(
    routes.map((route) =>
      HttpRouter.route(route.method, route.path, (request) =>
        Effect.gen(function* () {
          const params = yield* HttpRouter.params;
          const query = yield* HttpServerRequest.ParsedSearchParams;
          const result = yield* bus.dispatchContextEffect<HttpEventContext>(
            route.event,
            (store) => {
              const bodyParsers = parsers.get(route.handler);
              store.set(httpPayloadInput, {
                path: params,
                query,
                ...(bodyParsers ? { bodyParsers } : {}),
              });
              return { input: request, request, store, result: undefined };
            },
            { source: "http", module },
          );
          if (!HttpServerResponse.isHttpServerResponse(result)) {
            return yield* Effect.fail(
              // @effect-diagnostics-next-line globalErrorInEffectFailure:off
              new TypeError(`${route.method} ${route.path} must return an HttpServerResponse`),
            );
          }
          return result;
        }),
      ),
    ),
  );
}
