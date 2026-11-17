import { Module } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import {
  HttpMiddleware,
  HttpRouter,
  HttpServer,
  HttpServerRespondable,
  HttpStaticServer,
} from "effect/http";
import { RateLimiter } from "effect/persistence";
import { registerHandlers } from "./routing/register-handlers.js";
import { registeredRoutes } from "./routing/registered-routes.js";
import { HttpPayloadMiddleware } from "./middleware/payload.js";
import { assertPayloadOptions } from "./payload/assert-payload-options.js";
import { httpFeatures } from "./http/options.js";
import { rateLimit } from "./middleware/rate-limit.js";
import type { Class, MetadataReader, ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import type { HttpModuleOptions } from "./types/http.js";

@Module({ deps: [EventModule] })
export class HttpModule {
  static getRoutes(graph: ModuleGraph) {
    return registeredRoutes(graph, HttpModule);
  }

  static getPayload(target: Class, reader: MetadataReader = metadata) {
    const attached = EventModule.getMiddleware(target, reader).filter(
      (entry) => entry.middleware === HttpPayloadMiddleware,
    );
    if (attached.length > 1)
      throw new Error(`${target.name} has multiple HTTP payload declarations`);
    const registration = attached[0];
    if (!registration) return undefined;
    assertPayloadOptions(registration.parameters);
    return registration.parameters;
  }

  static configure(
    options: readonly (HttpModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const registrars = options.flatMap((option) => (option?.routes ? [option.routes] : []));
    if (registrars.length > 1)
      throw new Error("Register HttpModule with manual routes at most once");
    const routes = registeredRoutes(graph, HttpModule);
    for (const module of graph.modules) {
      if (
        EventModule.getMiddleware(module, graph.metadata).some(
          (entry) => entry.middleware === HttpPayloadMiddleware,
        )
      )
        throw new Error("HTTP payload middleware must be attached to a handler");
    }
    const routed = new Set(routes.map((route) => route.handler));
    for (const handler of EventModule.getHandlers(graph)) {
      if (HttpModule.getPayload(handler, graph.metadata) && !routed.has(handler))
        throw new Error(`${handler.name} declares an HTTP payload without an HTTP route`);
    }
    const registrar = registrars[0];
    const features = httpFeatures(options);
    return {
      executions: [
        {
          inject: [EventBus, ...(registrar ? [registrar] : [])],
          execute: (
            bus: EventBus,
            manual?: InstanceType<NonNullable<HttpModuleOptions["routes"]>>,
          ) =>
            Effect.scoped(
              Effect.gen(function* () {
                const router = yield* HttpRouter.make;
                if (manual) yield* manual.register(router);
                yield* registerHandlers(router, bus, routes, HttpModule);
                if (features.static) {
                  const staticApp = yield* HttpStaticServer.make(features.static);
                  yield* router
                    .prefixed(features.static.prefix ?? "/")
                    .add(
                      "GET",
                      "/*",
                      staticApp.pipe(Effect.catch(HttpServerRespondable.toResponse)),
                    );
                }
                let app = router.asHttpEffect();
                if (features.rateLimit) {
                  const limiter = yield* RateLimiter.RateLimiter;
                  app = rateLimit(app, limiter, features.rateLimit, features.cors);
                } else if (features.cors) {
                  app = HttpMiddleware.cors(features.cors)(app);
                }
                yield* HttpServer.serveEffect(app);
                yield* HttpServer.logAddress;
                return yield* Effect.never;
              }),
            ),
        },
      ],
    };
  }
}
