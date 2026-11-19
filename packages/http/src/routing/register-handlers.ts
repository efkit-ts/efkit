import { Effect } from "effect";
import { HttpRouter } from "effect/http";
import { httpBodyParsers } from "../payload/body-parsers.js";
import type { EventBus } from "@effex/events";
import type { Class } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpEventContext } from "../types/context.js";
import type { RequestErrors } from "./request-errors.js";
import type { HttpServerResponse } from "effect/http";

export function registerHandlers(
  router: HttpRouter.HttpRouter,
  bus: EventBus,
  routes: readonly RegisteredHttpRoute[],
  errors: RequestErrors | undefined,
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
        module: route.owner,
      });
      return HttpRouter.route(route.method, route.path, (request) =>
        Effect.gen(function* () {
          errors?.match(request, route.owner);
          return (yield* dispatch((store) => {
            if (bodyParsers) {
              store.set(httpBodyParsers, bodyParsers);
            }
            return { input: request, request, store, result: undefined };
          })) as HttpServerResponse.HttpServerResponse;
        }),
      );
    }),
  );
}
