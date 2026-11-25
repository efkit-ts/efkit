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
import type { EventKey } from "@effex/events";
import { Module } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { EventBus, EventModule } from "@effex/events";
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
import * as NetAddress from "effect/net/NetAddress";
import { RateLimiter } from "effect/persistence";
import type { BodyParsers } from "./payload/read-body.js";
import type { HttpNativeRoute } from "./routing/native-routes.js";
import type { HttpEndpoint, HttpModuleOptions, RegisteredHttpRoute } from "./types/http.js";
import type { HttpPayloadOptions } from "./types/payload.js";
import { dispatchRequest } from "./events/dispatch-request.js";
import { HttpRequestHandler } from "./events/request-handler.js";
import { httpFeatures } from "./http/options.js";
import { httpRequestHandler } from "./metadata/request-handler.js";
import { HttpPayloadMiddleware } from "./middleware/payload.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { assertPayloadOptions } from "./payload/assert-payload-options.js";
import { parserPlans } from "./payload/parser-plans.js";
import { preparePayload } from "./payload/payload-plan.js";
import { NativeHttpRoutes } from "./routing/native-http-routes.js";
import { registerHandlers } from "./routing/register-handlers.js";
import { registeredRoutes } from "./routing/registered-routes.js";
import { RequestErrors } from "./routing/request-errors.js";

type OwnedEndpoint = HttpEndpoint & { readonly owner: ModuleClass };

function routeKeyOf(method: string, path: string): string {
  return `${method} ${path === "*" ? "/*" : path}`;
}

function assertNoHandlerPayloadMiddleware(graph: ModuleGraph): void {
  for (const module of graph.modules) {
    if (
      EventModule.getMiddleware(module, graph.metadata).some(
        (entry) => entry.middleware === HttpPayloadMiddleware,
      )
    ) {
      throw new Error("HTTP payload middleware must be attached to a handler");
    }
  }
}

function collectPayloads(
  graph: ModuleGraph,
  routed: ReadonlySet<Class>,
): Map<Class, HttpPayloadOptions> {
  const payloads = new Map<Class, HttpPayloadOptions>();
  for (const handler of EventModule.getHandlers(graph)) {
    const payload = HttpModule.getPayload(handler, graph.metadata);
    if (!payload) {
      continue;
    }
    if (!routed.has(handler)) {
      throw new Error(`${handler.name} declares an HTTP payload without an HTTP route`);
    }
    payloads.set(handler, payload);
  }
  return payloads;
}

function isValidEndpoint(endpoint: OwnedEndpoint): boolean {
  return (
    Boolean(endpoint) &&
    HttpMethod.isHttpMethod(endpoint.method) &&
    typeof endpoint.path === "string" &&
    (endpoint.path === "*" || endpoint.path.startsWith("/")) &&
    (endpoint.errorBoundary === undefined || endpoint.errorBoundary === "endpoint") &&
    typeof endpoint.dispatch === "function"
  );
}

function validateEndpoints(endpoints: readonly OwnedEndpoint[], paths: Set<string>): void {
  for (const endpoint of endpoints) {
    if (!isValidEndpoint(endpoint)) {
      throw new TypeError("Invalid HTTP endpoint");
    }
    const key = routeKeyOf(endpoint.method, endpoint.path);
    if (paths.has(key)) {
      throw new Error(`Multiple HTTP handlers for ${key}`);
    }
    paths.add(key);
  }
}

function dispatchEndpoint(
  endpoint: OwnedEndpoint,
  request: HttpServerRequest.HttpServerRequest,
  bus: EventBus,
) {
  return Effect.suspend(() => endpoint.dispatch(request, bus, endpoint.owner));
}

function runNativeRoute(
  route: HttpNativeRoute,
  request: Parameters<(typeof route)["run"]>[0],
  params: Parameters<(typeof route)["run"]>[1],
  searchParams: Parameters<(typeof route)["run"]>[2],
) {
  return Effect.suspend(() => route.run(request, params, searchParams));
}

const HttpPlan = createToken<{
  readonly routes: readonly RegisteredHttpRoute[];
  readonly endpoints: readonly (HttpEndpoint & { readonly owner: ModuleClass })[];
  readonly features: ReturnType<typeof httpFeatures>;
  readonly registrar: HttpModuleOptions["routes"];
  readonly manualOwner?: ModuleClass;
  readonly staticOwner?: ModuleClass;
  readonly root: ModuleClass;
  readonly requestEvent?: EventKey;
  readonly payloads: ReadonlyMap<Class, ReturnType<typeof preparePayload>>;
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
    assertNoHandlerPayloadMiddleware(graph);
    const routed = new Set(routes.map((route) => route.handler));
    const payloads = collectPayloads(graph, routed);
    const registrar = registrars[0];
    // Plumbing handlers are class-keyed: the handler class itself is the
    // request envelope's event key (no public declaration, no symbol seam).
    const requestHandler =
      graph.metadata.get(httpRequestHandler, graph.root) ??
      (EventModule.getHandlers(graph).includes(HttpRequestHandler)
        ? HttpRequestHandler
        : undefined);
    const requestEvent = requestHandler;
    const parserPlan = parserPlans(graph, HttpModule, routes, (handler) => payloads.get(handler));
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
    const paths = new Set(routes.map((route) => routeKeyOf(route.method, route.path)));
    validateEndpoints(endpoints, paths);
    return {
      ownedProviders: parserPlan.ownedProviders,
      grants: parserPlan.grants,
      provide: [
        {
          token: HttpPlan,
          inject: parserPlan.bindings.map((binding) => binding.token),
          useFactory: (...plans: BodyParsers[]) => {
            const parsers = new Map<Class, BodyParsers>(
              parserPlan.bindings.map((binding, index) => [binding.handler, plans[index]!]),
            );
            return {
              routes,
              endpoints,
              features,
              registrar,
              root: graph.root,
              requestEvent,
              ...(manualOptions && { manualOwner: ownerOf(manualOptions) }),
              ...(staticOptions && { staticOwner: ownerOf(staticOptions) }),
              payloads: new Map(
                [...payloads].map(([handler, payload]) => [
                  handler,
                  preparePayload(payload, parsers.get(handler)),
                ]),
              ),
            };
          },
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
      payloads,
      manualOwner,
      staticOwner,
      root,
      requestEvent,
    } = context.get(HttpPlan);
    const bus = context.get(EventBus);
    const requestPolicy = dispatchRequest(bus, root, requestEvent);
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
            yield* register.pipe(
              Effect.provide(
                HttpRouter.middleware((app) =>
                  Effect.flatMap(HttpServerRequest.HttpServerRequest, (incoming) => {
                    errors?.match(incoming, manualOwner);
                    return requestPolicy.run(app, incoming);
                  }),
                ).layer,
              ),
            );
          }
          const native = yield* registerHandlers(router, bus, routes, errors, payloads);
          yield* router.addAll(
            endpoints.map((endpoint) =>
              HttpRouter.route(endpoint.method, endpoint.path, (request) => {
                errors?.match(request, endpoint.errorBoundary ?? endpoint.owner);
                return requestPolicy.run(dispatchEndpoint(endpoint, request, bus), request);
              }),
            ),
          );
          if (features.static) {
            const staticApp = yield* HttpStaticServer.make(features.static);
            yield* router.prefixed(features.static.prefix ?? "/").add("GET", "/*", (request) => {
              if (staticOwner) {
                errors?.match(request, staticOwner);
              }
              const handler = errors
                ? staticApp
                : staticApp.pipe(Effect.catch(HttpServerRespondable.toResponse));
              return requestPolicy.run(handler, request);
            });
          }
          let app = requestPolicy.withMisses(router.asHttpEffect());
          let limiter: RateLimiter.RateLimiter | undefined;
          if (features.rateLimit) {
            limiter = yield* RateLimiter.RateLimiter;
            app = rateLimit(app, limiter, features.rateLimit, features.cors);
          } else if (features.cors) {
            app = HttpMiddleware.cors(features.cors)(app);
          }
          const readyApp = Effect.andThen(readiness.ready, app);
          const served = errors
            ? HttpServer.serveEffect(errors.handle(readyApp), errors.middleware)
            : HttpServer.serveEffect(readyApp);
          // Native routes mirror the composed-router path exactly: one event
          // dispatch per request (the route, whose envelope carries the
          // request/response stages), with the same request-wide plain
          // wrappers around it. Wrapping in requestPolicy.run would dispatch
          // a Request event and nest a parent context the router never had.
          // Endpoints (WebSocket upgrades and friends) keep their request
          // envelope: they are host-lifetime handlers the Request event owns.
          const wrap = (routeApp: typeof app) => {
            let limited = routeApp;
            if (limiter !== undefined) {
              limited = rateLimit(routeApp, limiter, features.rateLimit!, features.cors);
            } else if (features.cors) {
              limited = HttpMiddleware.cors(features.cors)(routeApp);
            }
            const ready = Effect.andThen(readiness.ready, limited);
            return errors ? errors.handle(ready) : ready;
          };
          const nativeTable: readonly HttpNativeRoute[] = [
            ...native.map((route) => ({
              ...route,
              run: (
                request: Parameters<(typeof route)["run"]>[0],
                params: Parameters<(typeof route)["run"]>[1],
                searchParams: Parameters<(typeof route)["run"]>[2],
              ) => wrap(runNativeRoute(route, request, params, searchParams)),
            })),
            ...endpoints.map((endpoint) => ({
              method: endpoint.method,
              path: endpoint.path,
              paramNames: [],
              run: (request: HttpServerRequest.HttpServerRequest) => {
                errors?.match(request, endpoint.errorBoundary ?? endpoint.owner);
                return wrap(requestPolicy.run(dispatchEndpoint(endpoint, request, bus), request));
              },
            })),
          ];
          yield* Effect.provideService(served, NativeHttpRoutes, nativeTable);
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
