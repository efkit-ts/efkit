import type { Class, LifecycleStore } from "@efkit/core/contracts";
import type { EventBus } from "@efkit/events";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpRouter from "effect/http/HttpRouter";
import * as Scope from "effect/Scope";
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
  const run = (
    request: Request,
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, Scope.Scope> =>
    Effect.withFiber((fiber) => {
      const scope = Context.getUnsafe(fiber.context, Scope.Scope);
      const context = (store: LifecycleStore) => {
        const own = {
          input: request,
          request,
          store,
          result: undefined,
        } as HttpEventContext & { [httpPayloadPlan]?: ReturnType<typeof preparePayload> };
        if (payload !== undefined) {
          own[httpPayloadPlan] = payload;
        }
        return own;
      };
      return Effect.flatMap(
        Effect.provideService(dispatch(context), RequestScope, scope),
        requireResponse,
      );
    });
  return HttpRouter.route(route.method, route.path, (request) => {
    errors?.match(request, route.owner);
    return run(request);
  });
}
