import type { ModuleClass, ModuleContext } from "@efkit/core/contracts";
import { ApplicationReadiness, BackgroundWork } from "@efkit/core/extension";
import { EventBus } from "@efkit/events";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpMiddleware from "effect/http/HttpMiddleware";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerRespondable from "effect/http/HttpServerRespondable";
import * as NetAddress from "effect/net/NetAddress";
import * as Schema from "effect/Schema";
import type { HttpApp, HttpPlan } from "../types/http-plan.js";
import type { HttpModuleOptions } from "../types/http.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import type { HttpMount } from "./create-mount.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { bodySchema } from "../payload/body-schema.js";
import { preparePayload } from "../payload/payload-plan.js";
import { registerHandlers } from "../routing/register-handlers.js";
import { unreadBody } from "../routing/unread-body.js";
import { createMount } from "./create-mount.js";

/** A manual `routes` service registers its own routes, inside the request envelope. */
function mountManual(
  { errors, headers, request }: HttpMount,
  router: HttpRouter.HttpRouter,
  manual: { register(router: HttpRouter.HttpRouter): Effect.Effect<void> },
  owner: ModuleClass,
) {
  return manual.register(router).pipe(
    Effect.provide(
      HttpRouter.middleware((app) =>
        Effect.flatMap(HttpServerRequest.HttpServerRequest, (incoming) => {
          errors?.match(incoming, owner);
          headers?.match(incoming, owner);
          return request.run(app, incoming);
        }),
      ).layer,
    ),
  );
}

function mountStatic(
  { errors, headers, request }: HttpMount,
  router: HttpRouter.HttpRouter,
  plan: Pick<HttpPlan, "features" | "staticOwner">,
) {
  const files = plan.features.static;
  if (!files) {
    return Effect.void;
  }
  return Effect.gen(function* () {
    const { make } = yield* Effect.promise(() => import("effect/http/HttpStaticServer"));
    const staticApp = yield* make(files);
    yield* router.prefixed(files.prefix ?? "/").add("GET", "/*", (incoming) => {
      if (plan.staticOwner) {
        errors?.match(incoming, plan.staticOwner);
        headers?.match(incoming, plan.staticOwner);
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
 * then error reporting, then the configured response headers.
 */
function requestWrapper(
  { errors }: HttpMount,
  { features, headers }: Pick<HttpPlan, "features" | "headers">,
  ready: Effect.Effect<void, unknown>,
) {
  return Effect.gen(function* () {
    const limiter = features.rateLimit
      ? yield* Effect.flatMap(
          Effect.promise(() => import("effect/persistence")),
          ({ RateLimiter }) => RateLimiter.RateLimiter,
        )
      : undefined;
    return (app: HttpApp): HttpApp => {
      let limited = app;
      if (limiter && features.rateLimit) {
        limited = rateLimit(app, limiter, features.rateLimit, features.cors);
      } else if (features.cors) {
        limited = HttpMiddleware.cors(features.cors)(app);
      }
      const gated =
        (limiter && features.rateLimit) || features.cors
          ? Effect.andThen(ready, limited).pipe(
              HttpEffect.withPreResponseHandler(unreadBody.closeUnread),
            )
          : Effect.andThen(ready, limited);
      const handled = errors ? errors.handle(gated) : gated;
      return headers ? HttpEffect.withPreResponseHandler(handled, headers.add) : handled;
    };
  });
}

function needsSchemaCompiler(payload: HttpPayloadOptions): boolean {
  if (payload.path !== undefined || payload.query !== undefined || payload.header !== undefined) {
    return true;
  }
  if (payload.body === undefined) {
    return false;
  }
  return bodySchema(payload.body).model !== Schema.Unknown;
}

/** Resolves each routed payload's body parsers and prepares it for dispatch. */
function preparePayloads(plan: HttpPlan, module: ModuleContext<HttpModuleOptions>) {
  const parsers = new Map(plan.parsers.map(({ handler, token }) => [handler, module.get(token)]));
  const entries = [...plan.payloads];
  const build = (enable?: (schema: Schema.Constraint) => void) =>
    new Map(
      entries.map(([handler, payload]) => [
        handler,
        preparePayload(payload, parsers.get(handler), enable),
      ]),
    );
  if (!entries.some(([, payload]) => needsSchemaCompiler(payload))) {
    return Effect.succeed(build());
  }
  return Effect.map(
    Effect.promise(() => import("effect/schema/SchemaJITCompiler")),
    ({ enable }) => build((schema) => enable(schema.ast)),
  );
}

/** Builds the router from the plan, serves it, and keeps serving for the application's lifetime. */
export function serveHttp(plan: HttpPlan, module: ModuleContext<HttpModuleOptions>) {
  const mount = createMount(plan, module.get(EventBus));
  const registrar = plan.manual?.options?.routes;
  const manual = registrar && module.get(registrar);
  return Effect.gen(function* () {
    const payloads = yield* preparePayloads(plan, module);
    const background = yield* BackgroundWork;
    const readiness = yield* ApplicationReadiness;
    yield* background.start(
      Effect.gen(function* () {
        const router = yield* HttpRouter.make;
        if (manual && plan.manual) {
          yield* mountManual(mount, router, manual, plan.manual.owner);
        }
        yield* registerHandlers(router, mount, plan.routes, payloads);
        yield* router.addAll(
          plan.endpoints.map((endpoint) =>
            HttpRouter.route(endpoint.method, endpoint.path, mount.endpoint(endpoint)),
          ),
        );
        yield* mountStatic(mount, router, plan);
        const wrap = yield* requestWrapper(mount, plan, readiness.ready);
        const app = wrap(mount.request.withMisses(router.asHttpEffect()));
        const serve = mount.errors
          ? HttpServer.serveEffect(app, mount.errors.middleware)
          : HttpServer.serveEffect(app);
        // The server captures its base context once; flattening avoids copying
        // the inherited service map on the first request-scoped additions.
        yield* Effect.updateContext(serve, (context) => Context.makeUnsafe(context.mapUnsafe));
        const server = yield* HttpServer.HttpServer;
        yield* Effect.logInfo(`Listening on ${NetAddress.formatSocketAddress(server.address)}`);
        yield* Effect.logDebug("HTTP routes registered").pipe(
          Effect.annotateLogs({
            handlers: plan.routes.length,
            endpoints: plan.endpoints.length,
            manualRoutes: Boolean(manual),
            cors: plan.features.cors !== undefined,
            rateLimit: plan.features.rateLimit !== undefined,
            headers: plan.headers !== undefined,
            staticFiles: plan.features.static !== undefined,
          }),
        );
        return Effect.never;
      }),
    );
  });
}
