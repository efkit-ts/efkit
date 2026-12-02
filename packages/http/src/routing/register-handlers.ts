import type { Class, LifecycleStore } from "@effex/core/contracts";
import type { EventBus } from "@effex/events";
import type { Scope } from "effect";
import type { HttpServerResponse } from "effect/http";
import { Context, Effect } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import type { HttpMount } from "../features/create-mount.js";
import type { preparePayload } from "../payload/payload-plan.js";
import type { HttpEventContext } from "../types/context.js";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpNativeRoute } from "./native-routes.js";
import type { RequestErrors } from "./request-errors.js";
import { httpPayloadPlan } from "../payload/payload-binding.js";
import { RequestScope } from "../services/request-scope.js";
import { nativeRoutes } from "./native-routes.js";
import { requireResponse } from "./require-response.js";

type Request = HttpServerRequest.HttpServerRequest;

/**
 * Register every route on the composed router and return the native route
 * adapters for supported shapes. The router remains the source of truth;
 * native adapters register the returned table directly and skip the second
 * router lookup for matched requests.
 */
export function registerHandlers(
  router: HttpRouter.HttpRouter,
  { bus, errors }: HttpMount,
  routes: readonly RegisteredHttpRoute[],
  payloads: ReadonlyMap<Class, ReturnType<typeof preparePayload>>,
) {
  return Effect.gen(function* () {
    const prepared = routes.map((route) => prepareRoute(bus, route, errors, payloads));
    yield* router.addAll(prepared.map((entry) => entry.routerRoute)) as Effect.Effect<void>;
    return prepared.flatMap(({ native }) => (native ? [native] : []));
  });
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
  const routerRoute = HttpRouter.route(route.method, route.path, (request) => {
    errors?.match(request, route.owner);
    return run(request);
  });
  // Native adapters take concrete paths with `:param` segments; wildcards stay on the router.
  const concrete = route.path.startsWith("/") && !route.path.includes("*");
  const native: HttpNativeRoute | undefined =
    nativeRoutes.methods.has(route.method) && concrete
      ? {
          method: route.method,
          path: route.path,
          paramNames: [...route.path.matchAll(/:(\w+)/g)].map((found) => found[1]!),
          run: (request, params, searchParams) => {
            errors?.match(request, route.owner);
            return Effect.provide(
              run(request),
              Context.merge(
                Context.make(HttpRouter.RouteContext, { params, route: routerRoute }),
                Context.make(HttpServerRequest.ParsedSearchParams, searchParams),
              ),
            );
          },
        }
      : undefined;
  return { routerRoute, native };
}
