import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { httpBodyParsers } from "../payload/body-parsers.js";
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
    routes.map((route) => {
      const bodyParsers = parsers.get(route.handler);
      const dispatch = bus.prepareContextDispatch<HttpEventContext>(route.event, {
        source: "http",
        module,
      });
      return HttpRouter.route(route.method, route.path, (request) =>
        Effect.gen(function* () {
          const result = yield* dispatch((store) => {
            if (bodyParsers) {
              store.set(httpBodyParsers, bodyParsers);
            }
            return { input: request, request, store, result: undefined };
          });
          if (!HttpServerResponse.isHttpServerResponse(result)) {
            return yield* Effect.fail(
              // @effect-diagnostics-next-line globalErrorInEffectFailure:off
              new TypeError(`${route.method} ${route.path} must return an HttpServerResponse`),
            );
          }
          return result;
        }),
      );
    }),
  );
}
