import { Module } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import {
  HttpMiddleware,
  HttpMethod,
  HttpRouter,
  HttpServer,
  HttpServerRespondable,
  HttpStaticServer,
} from "effect/http";
import { RateLimiter } from "effect/persistence";
import * as NetAddress from "effect/net/NetAddress";
import { registerHandlers } from "./routing/register-handlers.js";
import { registeredRoutes } from "./routing/registered-routes.js";
import { HttpPayloadMiddleware } from "./middleware/payload.js";
import { assertPayloadOptions } from "./payload/assert-payload-options.js";
import { httpFeatures } from "./http/options.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { parserPlans } from "./payload/parser-plans.js";
import type { BodyParser } from "./contracts/abstracts/body-parser.js";
import type {
  ApplicationHookContext,
  Class,
  ConfigurableModule,
  MetadataReader,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
} from "@effex/core/contracts";
import type { HttpEndpoint, HttpModuleOptions, RegisteredHttpRoute } from "./types/http.js";

const HttpPlan = createToken<{
  readonly routes: readonly RegisteredHttpRoute[];
  readonly endpoints: readonly HttpEndpoint[];
  readonly features: ReturnType<typeof httpFeatures>;
  readonly registrar: HttpModuleOptions["routes"];
  readonly parsers: ReadonlyMap<
    Class,
    {
      readonly custom: ReadonlyMap<string, BodyParser>;
      readonly explicit?: BodyParser;
    }
  >;
}>("http/plan");

@Module<ConfigurableModule<HttpModuleOptions | undefined>>({ deps: [EventModule] })
export class HttpModule implements ModuleLifecycle {
  static getRoutes(graph: ModuleGraph) {
    return registeredRoutes(graph, HttpModule);
  }

  static getPayload(target: Class, reader: MetadataReader = metadata) {
    const attached = EventModule.getMiddleware(target, reader).filter(
      (entry) => entry.middleware === HttpPayloadMiddleware,
    );
    if (attached.length > 1) {
      throw new Error(`${target.name} has multiple HTTP payload declarations`);
    }
    const registration = attached[0];
    if (!registration) {
      return undefined;
    }
    assertPayloadOptions(registration.parameters);
    return registration.parameters;
  }

  static configure(
    options: readonly (HttpModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const registrars = options.flatMap((option) => (option?.routes ? [option.routes] : []));
    if (registrars.length > 1) {
      throw new Error("Register HttpModule with manual routes at most once");
    }
    const routes = registeredRoutes(graph, HttpModule);
    for (const module of graph.modules) {
      if (
        EventModule.getMiddleware(module, graph.metadata).some(
          (entry) => entry.middleware === HttpPayloadMiddleware,
        )
      ) {
        throw new Error("HTTP payload middleware must be attached to a handler");
      }
    }
    const routed = new Set(routes.map((route) => route.handler));
    for (const handler of EventModule.getHandlers(graph)) {
      if (HttpModule.getPayload(handler, graph.metadata) && !routed.has(handler)) {
        throw new Error(`${handler.name} declares an HTTP payload without an HTTP route`);
      }
    }
    const registrar = registrars[0];
    const parserPlan = parserPlans(
      graph,
      HttpModule,
      routes,
      EventModule.getHandlerOwners(graph),
      (handler) => HttpModule.getPayload(handler, graph.metadata),
    );
    const features = httpFeatures(options);
    const endpoints = options.flatMap((option) => {
      if (option?.endpoints === undefined) {
        return [];
      }
      if (!Array.isArray(option.endpoints)) {
        throw new TypeError("HTTP endpoints must be an array");
      }
      return option.endpoints;
    });
    const routeKey = (method: string, path: string) => `${method} ${path === "*" ? "/*" : path}`;
    const paths = new Set(routes.map((route) => routeKey(route.method, route.path)));
    for (const endpoint of endpoints) {
      if (
        !endpoint ||
        !HttpMethod.isHttpMethod(endpoint.method) ||
        typeof endpoint.path !== "string" ||
        (endpoint.path !== "*" && !endpoint.path.startsWith("/")) ||
        typeof endpoint.dispatch !== "function"
      ) {
        throw new TypeError("Invalid HTTP endpoint");
      }
      const key = routeKey(endpoint.method, endpoint.path);
      if (paths.has(key)) {
        throw new Error(`Multiple HTTP handlers for ${key}`);
      }
      paths.add(key);
    }
    return {
      ownedProviders: parserPlan.ownedProviders,
      grants: parserPlan.grants,
      provide: [
        {
          token: HttpPlan,
          inject: parserPlan.bindings.map((binding) => binding.token),
          useFactory: (
            ...plans: {
              readonly custom: ReadonlyMap<string, BodyParser>;
              readonly explicit?: BodyParser;
            }[]
          ) => ({
            routes,
            endpoints,
            features,
            registrar,
            parsers: new Map(
              parserPlan.bindings.map((binding, index) => [binding.handler, plans[index]!]),
            ),
          }),
        },
      ],
    };
  }

  onStartupStart(context: ApplicationHookContext) {
    const { routes, endpoints, features, registrar, parsers } = context.get(HttpPlan);
    const bus = context.get(EventBus);
    const manual = registrar ? context.get(registrar) : undefined;
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      yield* background.start(
        Effect.gen(function* () {
          const router = yield* HttpRouter.make;
          if (manual) {
            yield* manual.register(router);
          }
          yield* registerHandlers(router, bus, routes, HttpModule, parsers);
          yield* router.addAll(
            endpoints.map((endpoint) =>
              HttpRouter.route(endpoint.method, endpoint.path, (request) =>
                endpoint.dispatch(request, bus, HttpModule),
              ),
            ),
          );
          if (features.static) {
            const staticApp = yield* HttpStaticServer.make(features.static);
            yield* router
              .prefixed(features.static.prefix ?? "/")
              .add("GET", "/*", staticApp.pipe(Effect.catch(HttpServerRespondable.toResponse)));
          }
          let app = router.asHttpEffect();
          if (features.rateLimit) {
            const limiter = yield* RateLimiter.RateLimiter;
            app = rateLimit(app, limiter, features.rateLimit, features.cors);
          } else if (features.cors) {
            app = HttpMiddleware.cors(features.cors)(app);
          }
          yield* HttpServer.serveEffect(Effect.andThen(readiness.ready, app));
          const server = yield* HttpServer.HttpServer;
          yield* Effect.logInfo(`Listening on ${NetAddress.formatSocketAddress(server.address)}`);
          yield* Effect.logDebug("HTTP routes registered").pipe(
            Effect.annotateLogs({
              handlers: routes.length,
              endpoints: endpoints.length,
              manualRoutes: Boolean(manual),
              cors: features.cors !== undefined,
              rateLimit: features.rateLimit !== undefined,
              staticFiles: features.static !== undefined,
            }),
          );
          return Effect.never;
        }),
      );
    });
  }
}
