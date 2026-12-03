import type { Class, LifecycleStore } from "@effex/core/contracts";
import type { EventBus } from "@effex/events";
import type { Scope } from "effect";
import type { HttpServerRequest, HttpServerResponse } from "effect/http";
import { Effect } from "effect";
import { HttpRouter } from "effect/http";
import type { HttpMount } from "../features/create-mount.js";
import type { preparePayload } from "../payload/payload-plan.js";
import type { HttpEventContext } from "../types/context.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { RequestErrors } from "./request-errors.js";
import { httpPayloadPlan } from "../payload/payload-binding.js";
import { RequestScope } from "../services/request-scope.js";
import { requireResponse } from "./require-response.js";

type Request = HttpServerRequest.HttpServerRequest;

/** Register every declared route on the composed router. */
export function registerHandlers(
  router: HttpRouter.HttpRouter,
  { bus, errors }: HttpMount,
  routes: readonly RegisteredHttpRoute[],
  payloads: ReadonlyMap<Class, ReturnType<typeof preparePayload>>,
) {
  return router.addAll(
    routes.map((route) => prepareRoute(bus, route, errors, payloads)),
  ) as Effect.Effect<void>;
}

function prepareRoute(
  bus: EventBus,
  route: RegisteredHttpRoute,
  errors: RequestErrors | undefined,
  payloads: ReadonlyMap<Class, ReturnType<typeof preparePayload>>,
) {
  const dispatch = bus.prepareContextDispatch<HttpEventContext>(
    route.event,
    { source: "http", module: route.owner },
    "owned",
  );
  const payload = payloads.get(route.handler);
  const createContext = (request: Request) => (store: LifecycleStore) =>
    ({
      input: request,
      request,
      store,
      result: undefined,
      ...(payload === undefined ? {} : { [httpPayloadPlan]: payload }),
    }) as HttpEventContext;
  const run = (
    request: Request,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, Scope.Scope> =>
    Effect.flatMap(Effect.scope, (scope) =>
      Effect.flatMap(
        Effect.provideService(dispatch(createContext(request)), RequestScope, scope),
        requireResponse,
      ),
    );
  return HttpRouter.route(route.method, route.path, (request) => {
    errors?.match(request, route.owner);
    return run(request);
  });
}
