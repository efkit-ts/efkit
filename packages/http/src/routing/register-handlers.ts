import { Effect } from "effect";
import { HttpRouter } from "effect/http";
import { httpBodyParsers } from "../payload/body-parsers.js";
import { requireResponse } from "./require-response.js";
import type { EventBus, EventKey, Route } from "@effex/events";
import type { Class, LifecycleStore } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpEventContext } from "../types/context.js";
import type { RequestErrors } from "./request-errors.js";
import type { HttpServerRequest } from "effect/http";

type Request = HttpServerRequest.HttpServerRequest;

export function registerHandlers(
  router: HttpRouter.HttpRouter,
  bus: EventBus,
  routes: readonly RegisteredHttpRoute[],
  envelope: EventKey | Pick<Route, "before" | "after">,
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
      const dispatch = bus.prepareContextDispatch<HttpEventContext>(
        route.event,
        { source: "http", module: route.owner },
        "owned",
        envelope,
      );
      const requestContext = (request: Request, store: LifecycleStore) => ({
        input: request,
        request,
        store,
        result: undefined,
      });
      const createContext = bodyParsers
        ? (request: Request, store: LifecycleStore) => {
            store.set(httpBodyParsers, bodyParsers);
            return requestContext(request, store);
          }
        : requestContext;
      const run = (request: Request) =>
        Effect.flatMap(
          dispatch((store) => createContext(request, store)),
          requireResponse,
        );
      return HttpRouter.route(
        route.method,
        route.path,
        errors
          ? (request) =>
              Effect.suspend(() => {
                errors.match(request, route.owner);
                return run(request);
              })
          : run,
      );
    }),
  );
}
