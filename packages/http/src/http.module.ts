import { Module } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { EventBus, EventModule } from "@effex/events";
import { EventTiming } from "@effex/core/runtime";
import { Effect } from "effect";
import {
  HttpMiddleware,
  HttpMethod,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerRespondable,
  HttpStaticServer,
} from "effect/http";
import { RateLimiter } from "effect/persistence";
import * as NetAddress from "effect/net/NetAddress";
import { registerHandlers } from "./routing/register-handlers.js";
import { registeredRoutes } from "./routing/registered-routes.js";
import { RequestErrors } from "./routing/request-errors.js";
import { HttpPayloadMiddleware } from "./middleware/payload.js";
import { HttpRequestHandler } from "./events/request-handler.js";
import { dispatchRequest } from "./events/dispatch-request.js";
import { httpRequestHandler } from "./metadata/request-handler.js";
import { assertPayloadOptions } from "./payload/assert-payload-options.js";
import { httpFeatures } from "./http/options.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { parserPlans } from "./payload/parser-plans.js";
import type { BodyParser } from "./contracts/abstracts/body-parser.js";
import type { EventKey } from "@effex/events";
import type {
  ApplicationHookContext,
  Class,
  ConfigurableModule,
  MetadataReader,
  ModuleContribution,
  ModuleGraph,
  ModuleClass,
  ModuleLifecycle,
} from "@effex/core/contracts";
import type { HttpEndpoint, HttpModuleOptions, RegisteredHttpRoute } from "./types/http.js";

const HttpPlan = createToken<{
  readonly routes: readonly RegisteredHttpRoute[];
  readonly endpoints: readonly (HttpEndpoint & { readonly owner: ModuleClass })[];
  readonly features: ReturnType<typeof httpFeatures>;
  readonly registrar: HttpModuleOptions["routes"];
  readonly manualOwner?: ModuleClass;
  readonly staticOwner?: ModuleClass;
  readonly root: ModuleClass;
  readonly requestEvent?: EventKey;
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
    const requestHandler =
      graph.metadata.get(httpRequestHandler, graph.root) ??
      (EventModule.getHandlers(graph).includes(HttpRequestHandler)
        ? HttpRequestHandler
        : undefined);
    const requestEvent = requestHandler
      ? EventModule.getEvent(requestHandler, graph.metadata)
      : undefined;
    const parserPlan = parserPlans(graph, HttpModule, routes, (handler) =>
      HttpModule.getPayload(handler, graph.metadata),
    );
    const features = httpFeatures(options);
    const owners = new Map(
      graph.uses.filter((use) => use.module === HttpModule).map((use) => [use.options, use.owner]),
    );
    const ownerOf = (option: HttpModuleOptions) => owners.get(option) ?? graph.root;
    const manualOptions = options.find((option) => option?.routes);
    const staticOptions = options.find((option) => option?.static);
    const endpoints = options.flatMap((option) => {
      if (option?.endpoints === undefined) {
        return [];
      }
      if (!Array.isArray(option.endpoints)) {
        throw new TypeError("HTTP endpoints must be an array");
      }
      return option.endpoints.map((endpoint) => ({ ...endpoint, owner: ownerOf(option) }));
    });
    const routeKey = (method: string, path: string) => `${method} ${path === "*" ? "/*" : path}`;
    const paths = new Set(routes.map((route) => routeKey(route.method, route.path)));
    for (const endpoint of endpoints) {
      if (
        !endpoint ||
        !HttpMethod.isHttpMethod(endpoint.method) ||
        typeof endpoint.path !== "string" ||
        (endpoint.path !== "*" && !endpoint.path.startsWith("/")) ||
        (endpoint.errorBoundary !== undefined && endpoint.errorBoundary !== "endpoint") ||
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
            root: graph.root,
            requestEvent,
            ...(manualOptions && { manualOwner: ownerOf(manualOptions) }),
            ...(staticOptions && { staticOwner: ownerOf(staticOptions) }),
            parsers: new Map(
              parserPlan.bindings.map((binding, index) => [binding.handler, plans[index]!]),
            ),
          }),
        },
      ],
    };
  }

  onStartupStart(context: ApplicationHookContext) {
    const {
      routes,
      endpoints,
      features,
      registrar,
      parsers,
      manualOwner,
      staticOwner,
      root,
      requestEvent,
    } = context.get(HttpPlan);
    const bus = context.get(EventBus);
    const request = dispatchRequest(bus, root, requestEvent);
    const manual = registrar ? context.get(registrar) : undefined;
    const errors =
      bus.hasErrorHandlers() ||
      [...routes, ...endpoints].some(({ owner }) => bus.hasErrorHandlers(owner)) ||
      bus.hasErrorHandlers(manualOwner) ||
      bus.hasErrorHandlers(staticOwner)
        ? new RequestErrors(bus)
        : undefined;
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      yield* background.start(
        Effect.gen(function* () {
          const router = yield* HttpRouter.make;
          if (manual && manualOwner) {
            const register = manual.register(router);
            yield* errors
              ? register.pipe(
                  Effect.provide(
                    HttpRouter.middleware((app) =>
                      Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
                        errors.match(request, manualOwner);
                        return app;
                      }),
                    ).layer,
                  ),
                )
              : register;
          }
          yield* registerHandlers(router, bus, routes, errors, parsers);
          yield* router.addAll(
            endpoints.map((endpoint) =>
              HttpRouter.route(endpoint.method, endpoint.path, (request) => {
                errors?.match(request, endpoint.errorBoundary ?? endpoint.owner);
                return endpoint.dispatch(request, bus, endpoint.owner);
              }),
            ),
          );
          if (features.static) {
            const staticApp = yield* HttpStaticServer.make(features.static);
            yield* router.prefixed(features.static.prefix ?? "/").add("GET", "/*", (request) => {
              if (staticOwner) {
                errors?.match(request, staticOwner);
              }
              return errors
                ? staticApp
                : staticApp.pipe(Effect.catch(HttpServerRespondable.toResponse));
            });
          }
          const routing = router.asHttpEffect();
          let app = request(EventTiming.step("http.route", () => routing));
          if (features.rateLimit) {
            const limiter = yield* RateLimiter.RateLimiter;
            app = rateLimit(app, limiter, features.rateLimit, features.cors);
          } else if (features.cors) {
            app = HttpMiddleware.cors(features.cors)(app);
          }
          const readyApp = EventTiming.ensure("http", "request", () =>
            Effect.andThen(
              EventTiming.step("http.ready", () => readiness.ready),
              app,
            ),
          );
          yield* errors
            ? HttpServer.serveEffect(errors.handle(readyApp), errors.middleware)
            : HttpServer.serveEffect(readyApp);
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
