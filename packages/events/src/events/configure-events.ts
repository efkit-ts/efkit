import type { MetadataReader, ModuleClass, Provider, ServiceClass } from "@efkit/core/contracts";
import { serviceKey } from "@efkit/core";
import { LifecycleRunner, ModuleEffectContext, OperationScope } from "@efkit/core/contracts";
import { isModule } from "@efkit/core/extension";
import type { AppMiddlewareEntry, EventUse } from "../types/events.js";
import { EventBus } from "../services/event-bus.js";
import { appMiddleware } from "./app-middleware.js";
import { buildEventBus } from "./build-event-bus.js";
import { declaredMiddleware } from "./declared-middleware.js";
import { errorRoutes } from "./error-routes-plan.js";
import { eventLifecycles } from "./lifecycles.js";
import { middlewareCatalog } from "./middleware-catalog.js";
import { middlewareReplacements } from "./middleware-replacements.js";
import { moduleMiddleware } from "./module-middleware.js";
import { registeredHandlers } from "./registered-handlers.js";
import { routeDescriptors } from "./route-descriptors.js";
import { validateMiddlewareStages } from "./validate-middleware-stages.js";

export interface EventPlan {
  /** Every class the bus needs, with the modules that declared it. */
  readonly services: ReadonlyMap<ServiceClass, ReadonlySet<ModuleClass>>;
  readonly provider: Provider;
}

export function configureEvents(
  uses: readonly EventUse[],
  metadata: MetadataReader,
  eventModule: ModuleClass,
  root: ModuleClass,
  settings: {
    readonly timeout?: number | undefined;
    readonly middleware?: readonly AppMiddlewareEntry[] | undefined;
  } = {},
): EventPlan {
  const options = uses.map((use) => use.options ?? {});
  const handlers = registeredHandlers(uses, (target) => isModule(metadata, target));
  const errors = errorRoutes(uses, metadata, (target) => isModule(metadata, target), handlers);
  const lifecycles = eventLifecycles(options);
  const catalog = middlewareCatalog(metadata);
  // The app-wide list comes first: its stages precede every module's own middleware.
  const declared = [
    ...appMiddleware(settings.middleware, eventModule),
    ...declaredMiddleware(uses),
  ];
  const replacements = middlewareReplacements(declared, metadata, handlers);
  const scopes = moduleMiddleware(
    declared,
    replacements.hasReplacements ? () => {} : catalog.methods,
  );
  if (!replacements.hasReplacements) {
    validateMiddlewareStages(scopes.global.values(), lifecycles.declarations, catalog);
  }
  const descriptors = routeDescriptors(
    handlers,
    metadata,
    lifecycles,
    scopes,
    catalog,
    replacements,
  );
  for (const [owner, routes] of errors) {
    for (const handler of routes.keys()) {
      catalog.addService(handler, owner);
    }
  }
  const groups = options.flatMap(({ handlers }) => (handlers ? [handlers] : []));
  const tokens = [...catalog.services.keys()];
  return {
    services: catalog.services,
    provider: {
      token: EventBus,
      *use() {
        const runner = yield* serviceKey(LifecycleRunner);
        const operations = yield* serviceKey(OperationScope);
        const contexts = yield* serviceKey(ModuleEffectContext);
        const instances: unknown[] = [];
        for (const token of tokens) {
          instances.push(yield* serviceKey(token));
        }
        return buildEventBus(
          {
            runner,
            operations,
            contexts,
            tokens,
            descriptors,
            eventModule,
            groups,
            errors,
            root,
            timeout: settings.timeout,
          },
          instances,
        );
      },
      dispose: (bus: EventBus) => bus.close(),
    },
  };
}
