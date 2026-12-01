import type { ModuleClass, ModuleContext } from "@effex/core/contracts";
import { ApplicationReadiness, BackgroundWork } from "@effex/core/extension";
import { EventBus } from "@effex/events";
import { Effect } from "effect";
import {
  HttpMiddleware,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerRespondable,
  HttpStaticServer,
} from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { RateLimiter } from "effect/persistence";
import type { HttpNativeRoute } from "../routing/native-routes.js";
import type { HttpApp, HttpPlan } from "../types/http-plan.js";
import type { HttpModuleOptions } from "../types/http.js";
import type { HttpMount } from "./create-mount.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { preparePayload } from "../payload/payload-plan.js";
import { NativeHttpRoutes } from "../routing/native-http-routes.js";
import { registerHandlers } from "../routing/register-handlers.js";
import { createMount } from "./create-mount.js";

/** A manual `routes` service registers its own routes, inside the request envelope. */
function mountManual(
  { errors, request }: HttpMount,
  router: HttpRouter.HttpRouter,
  manual: { register(router: HttpRouter.HttpRouter): Effect.Effect<void> },
  owner: ModuleClass,
) {
  return manual.register(router).pipe(
    Effect.provide(
      HttpRouter.middleware((app) =>
        Effect.flatMap(HttpServerRequest.HttpServerRequest, (incoming) => {
          errors?.match(incoming, owner);
          return request.run(app, incoming);
        }),
      ).layer,
    ),
  );
}

function mountStatic(
  { errors, request }: HttpMount,
  router: HttpRouter.HttpRouter,
  plan: Pick<HttpPlan, "features" | "staticOwner">,
) {
  const files = plan.features.static;
  if (!files) {
    return Effect.void;
  }
  return Effect.gen(function* () {
    const staticApp = yield* HttpStaticServer.make(files);
    yield* router.prefixed(files.prefix ?? "/").add("GET", "/*", (incoming) => {
      if (plan.staticOwner) {
        errors?.match(incoming, plan.staticOwner);
      }
      const handler = errors
        ? staticApp
        : staticApp.pipe(Effect.catch(HttpServerRespondable.toResponse));
      return request.run(handler, incoming);
    });
  });
}

/**
 * One wrapper for every way a request enters: rate limiting or CORS, then the readiness gate,
 * then error reporting. The composed router and the native routes share it.
 */
function requestWrapper(
  { errors }: HttpMount,
  features: HttpPlan["features"],
  ready: Effect.Effect<void, unknown>,
) {
  return Effect.gen(function* () {
    const limiter = features.rateLimit ? yield* RateLimiter.RateLimiter : undefined;
    return (app: HttpApp): HttpApp => {
      const limited =
        limiter && features.rateLimit
          ? rateLimit(app, limiter, features.rateLimit, features.cors)
          : features.cors
            ? HttpMiddleware.cors(features.cors)(app)
            : app;
      const gated = Effect.andThen(ready, limited);
      return errors ? errors.handle(gated) : gated;
    };
  });
}

/** The table a native server adapter may bind directly, wrapped like the composed router. */
function nativeTable(
  mount: HttpMount,
  routes: readonly HttpNativeRoute[],
  plan: HttpPlan,
  wrap: (app: HttpApp) => HttpApp,
): readonly HttpNativeRoute[] {
  return [
    ...routes.map((route) => ({
      ...route,
      run: (
        request: HttpServerRequest.HttpServerRequest,
        params: Parameters<HttpNativeRoute["run"]>[1],
        searchParams: Parameters<HttpNativeRoute["run"]>[2],
      ) => wrap(Effect.suspend(() => route.run(request, params, searchParams))),
    })),
    ...plan.endpoints.map((endpoint) => ({
      method: endpoint.method,
      path: endpoint.path,
      paramNames: [],
      run: (request: HttpServerRequest.HttpServerRequest) =>
        wrap(mount.endpoint(endpoint)(request)),
    })),
  ];
}

/** Resolves each routed payload's body parsers and prepares it for dispatch. */
function preparePayloads(plan: HttpPlan, module: ModuleContext<HttpModuleOptions>) {
  const parsers = new Map(plan.parsers.map(({ handler, token }) => [handler, module.get(token)]));
  return new Map(
    [...plan.payloads].map(([handler, payload]) => [
      handler,
      preparePayload(payload, parsers.get(handler)),
    ]),
  );
}

/** Builds the router from the plan, serves it, and keeps serving for the application's lifetime. */
export function serveHttp(plan: HttpPlan, module: ModuleContext<HttpModuleOptions>) {
  const mount = createMount(plan, module.get(EventBus));
  const registrar = plan.manual?.options?.routes;
  const manual = registrar && module.get(registrar);
  const payloads = preparePayloads(plan, module);
  return Effect.gen(function* () {
    const background = yield* BackgroundWork;
    const readiness = yield* ApplicationReadiness;
    yield* background.start(
      Effect.gen(function* () {
        const router = yield* HttpRouter.make;
        if (manual && plan.manual) {
          yield* mountManual(mount, router, manual, plan.manual.owner);
        }
        const native = yield* registerHandlers(router, mount, plan.routes, payloads);
        yield* router.addAll(
          plan.endpoints.map((endpoint) =>
            HttpRouter.route(endpoint.method, endpoint.path, mount.endpoint(endpoint)),
          ),
        );
        yield* mountStatic(mount, router, plan);
        const wrap = yield* requestWrapper(mount, plan.features, readiness.ready);
        const app = wrap(mount.request.withMisses(router.asHttpEffect()));
        const served = mount.errors
          ? HttpServer.serveEffect(app, mount.errors.middleware)
          : HttpServer.serveEffect(app);
        yield* Effect.provideService(
          served,
          NativeHttpRoutes,
          nativeTable(mount, native, plan, wrap),
        );
        const server = yield* HttpServer.HttpServer;
        yield* Effect.logInfo(`Listening on ${NetAddress.formatSocketAddress(server.address)}`);
        yield* Effect.logDebug("HTTP routes registered").pipe(
          Effect.annotateLogs({
            handlers: plan.routes.length,
            endpoints: plan.endpoints.length,
            manualRoutes: Boolean(manual),
            cors: plan.features.cors !== undefined,
            rateLimit: plan.features.rateLimit !== undefined,
            staticFiles: plan.features.static !== undefined,
          }),
        );
        return Effect.never;
      }),
    );
  });
}
