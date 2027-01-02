import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import { AnyLifecycle, eventMetadata, eventName, methodsFor, ordered } from "@efkit/event-bus";
import type {
  EventDeclaration,
  EventKey,
  EventLifecycle,
  EventLifecycles,
  HandlerClass,
  MiddlewareClass,
  MiddlewareRegistration,
  RouteDefinition,
  StageMethod,
} from "../types/events.js";
import type { middlewareCatalog } from "./middleware-catalog.js";
import type { middlewareReplacements } from "./middleware-replacements.js";
import type { moduleMiddleware } from "./module-middleware.js";
import { validateMiddlewareStages } from "./validate-middleware-stages.js";

function attachParameters(method: StageMethod, registration: MiddlewareRegistration): StageMethod {
  return {
    ...method,
    ...("parameters" in registration ? { parameters: registration.parameters } : {}),
  };
}

function selectStages(
  lifecycle: EventLifecycle,
  names: readonly string[],
  uses: readonly MiddlewareRegistration[],
  catalog: ReadonlyMap<
    MiddlewareClass,
    ReadonlyMap<EventLifecycle, ReadonlyMap<string, readonly StageMethod[]>>
  >,
): RouteDefinition["before"] {
  if (names.length === 0) {
    return [];
  }
  const selected = new Set(names);
  const stages = new Map<string, StageMethod[]>();
  for (const registration of uses) {
    const middleware = catalog.get(registration.middleware);
    if (!middleware) {
      throw new Error(`Missing middleware methods: ${registration.middleware.name}`);
    }
    const declared = middleware.get(lifecycle);
    for (const [name, methods] of declared ?? []) {
      if (!selected.has(name)) {
        continue;
      }
      const group = stages.get(name) ?? [];
      for (const method of methods) {
        group.push(attachParameters(method, registration));
      }
      stages.set(name, group);
    }
    const any = middleware.get(AnyLifecycle);
    if (!any) {
      continue;
    }
    for (const name of names) {
      const methods = any.get(lifecycle.before.includes(name) ? "before" : "after") ?? [];
      const group = stages.get(name) ?? [];
      for (const method of methods) {
        group.push(attachParameters({ ...method, stage: name }, registration));
      }
      stages.set(name, group);
    }
  }
  return names.map((name) => ({ name, methods: stages.get(name) ?? [] }));
}

function combineStages(
  names: readonly string[],
  ...groups: readonly RouteDefinition["before"][]
): RouteDefinition["before"] {
  return names.map((name, index) => ({
    name,
    methods: ordered(groups.flatMap((group) => group[index]?.methods ?? [])),
  }));
}

function handlerMiddleware(
  handler: HandlerClass,
  owner: ModuleClass,
  metadata: MetadataReader,
  scopes: ReturnType<typeof moduleMiddleware>,
  methods: ReturnType<typeof middlewareCatalog>["methods"],
) {
  const attached: MiddlewareRegistration[] = [];
  const scoped = scopes.local.get(owner);
  for (const registration of metadata.get(eventMetadata.attached, handler) ?? []) {
    const item = registration.middleware;
    if (registration.replace) {
      continue;
    }
    if (scopes.global.has(item) || scoped?.has(item)) {
      throw new Error(`${item.name} is registered in multiple scopes for ${handler.name}`);
    }
    attached.push(registration);
    methods(item, owner);
  }
  return attached;
}

function validateLocalMiddleware(
  local: ReadonlyMap<ModuleClass, ReadonlyMap<MiddlewareClass, MiddlewareRegistration>>,
  ownerStages: ReadonlyMap<ModuleClass, ReadonlySet<EventLifecycle>>,
  replacements: ReturnType<typeof middlewareReplacements>,
  catalog: ReturnType<typeof middlewareCatalog>,
  fallback: EventLifecycle,
): void {
  for (const [owner, middleware] of local) {
    const stages = ownerStages.get(owner) ?? new Set([fallback]);
    if (!replacements.hasReplacements || !ownerStages.has(owner)) {
      if (replacements.hasReplacements) {
        for (const registration of middleware.values()) {
          catalog.methods(registration.middleware, owner);
        }
      }
      validateMiddlewareStages(middleware.values(), stages, catalog);
    }
  }
}

interface ReplacementPlan {
  readonly metadata: MetadataReader;
  readonly catalog: ReturnType<typeof middlewareCatalog>;
  readonly scopes: ReturnType<typeof moduleMiddleware>;
  readonly replacements: ReturnType<typeof middlewareReplacements>;
  readonly originalLifecycles: Map<MiddlewareClass, ReadonlySet<EventLifecycle>>;
}

function resolveReplacedStages(
  plan: ReplacementPlan,
  groups: readonly MiddlewareRegistration[][],
  handler: HandlerClass,
  owner: ModuleClass,
  lifecycle: EventLifecycle,
): void {
  const { metadata, catalog, scopes, replacements, originalLifecycles } = plan;
  for (const registration of groups.flat()) {
    const registrationOwner = scopes.owners.get(registration) ?? owner;
    catalog.methods(registration.middleware, registrationOwner);
    const original = replacements.original(registration);
    if (!original) {
      continue;
    }
    let declared = originalLifecycles.get(original.middleware);
    if (!declared) {
      declared = new Set(
        methodsFor(original.middleware, metadata).map((method) => method.lifecycle),
      );
      originalLifecycles.set(original.middleware, declared);
    }
    const replacement = catalog.methodsByMiddleware.get(registration.middleware);
    if (
      (declared.has(lifecycle) || declared.has(AnyLifecycle)) &&
      !replacement?.has(lifecycle) &&
      !replacement?.has(AnyLifecycle)
    ) {
      throw new Error(
        `Middleware replacement "${registration.id}" has no hooks for ${handler.name}`,
      );
    }
  }
}

export function routeDescriptors(
  handlers: ReadonlyMap<HandlerClass, ModuleClass>,
  metadata: MetadataReader,
  lifecycles: EventLifecycles,
  scopes: ReturnType<typeof moduleMiddleware>,
  catalog: ReturnType<typeof middlewareCatalog>,
  replacements: ReturnType<typeof middlewareReplacements>,
) {
  const { global, local } = scopes;
  const { addService, methodsByMiddleware, methods } = catalog;
  const descriptors: RouteDefinition[] = [];
  const registered = new Set<EventKey>();
  const globalStages = new Map<
    EventLifecycle,
    {
      before: RouteDefinition["before"];
      after: RouteDefinition["after"];
    }
  >();
  const moduleStages = new Map<
    ModuleClass,
    Map<
      EventLifecycle,
      {
        before: RouteDefinition["before"];
        after: RouteDefinition["after"];
      }
    >
  >();
  const ownerStages = new Map<ModuleClass, Set<EventLifecycle>>();
  const originalLifecycles = new Map<MiddlewareClass, ReadonlySet<EventLifecycle>>();
  const replacementPlan: ReplacementPlan = {
    metadata,
    catalog,
    scopes,
    replacements,
    originalLifecycles,
  };
  for (const [handler, owner] of handlers) {
    const lifecycle = lifecycles.handlers.get(handler) ?? lifecycles.fallback;
    const stages = ownerStages.get(owner) ?? new Set<EventLifecycle>();
    stages.add(lifecycle);
    ownerStages.set(owner, stages);
  }
  validateLocalMiddleware(local, ownerStages, replacements, catalog, lifecycles.fallback);

  const globalPlanFor = (lifecycle: EventLifecycle) => {
    let plan = globalStages.get(lifecycle);
    if (!plan) {
      plan = {
        before: selectStages(
          lifecycle,
          lifecycle.before,
          [...global.values()],
          methodsByMiddleware,
        ),
        after: selectStages(lifecycle, lifecycle.after, [...global.values()], methodsByMiddleware),
      };
      globalStages.set(lifecycle, plan);
    }
    return plan;
  };

  const ownerPlanFor = (owner: ModuleClass, lifecycle: EventLifecycle) => {
    let plans = moduleStages.get(owner);
    if (!plans) {
      plans = new Map();
      moduleStages.set(owner, plans);
    }
    let plan = plans.get(lifecycle);
    if (!plan) {
      const uses = [...(local.get(owner)?.values() ?? [])];
      plan = {
        before: selectStages(lifecycle, lifecycle.before, uses, methodsByMiddleware),
        after: selectStages(lifecycle, lifecycle.after, uses, methodsByMiddleware),
      };
      plans.set(lifecycle, plan);
    }
    return plan;
  };

  const descriptorFor = (
    handler: HandlerClass,
    owner: ModuleClass,
    event: EventKey,
    declaration: EventDeclaration | undefined,
  ) => {
    const matcher = declaration?.matcher;
    const lifecycle = lifecycles.handlers.get(handler) ?? lifecycles.fallback;
    const attached = handlerMiddleware(
      handler,
      owner,
      metadata,
      scopes,
      replacements.hasReplacements ? () => {} : methods,
    );
    const groups = replacements.resolve(
      handler,
      owner,
      [[...global.values()], [...(local.get(owner)?.values() ?? [])], attached],
      scopes.owners,
    );
    const order = declaration?.order ?? {};
    const timeout = declaration?.timeout;
    if (replacements.hasReplacements) {
      resolveReplacedStages(replacementPlan, groups, handler, owner, lifecycle);
      validateMiddlewareStages(groups[0], lifecycles.declarations, catalog);
      validateMiddlewareStages(groups[1], ownerStages.get(owner) ?? new Set([lifecycle]), catalog);
      validateMiddlewareStages(groups[2], new Set([lifecycle]), catalog);
      return {
        event,
        matcher,
        handler,
        owner,
        order,
        ...(timeout === undefined ? {} : { timeout }),
        before: combineStages(
          lifecycle.before,
          ...groups.map((group) =>
            selectStages(lifecycle, lifecycle.before, group, methodsByMiddleware),
          ),
        ),
        after: combineStages(
          lifecycle.after,
          ...[...groups]
            .reverse()
            .map((group) => selectStages(lifecycle, lifecycle.after, group, methodsByMiddleware)),
        ),
      };
    }
    validateMiddlewareStages(attached, new Set([lifecycle]), catalog);
    const globalPlan = globalPlanFor(lifecycle);
    const ownerPlan = ownerPlanFor(owner, lifecycle);
    return {
      event,
      matcher,
      handler,
      owner,
      order,
      ...(timeout === undefined ? {} : { timeout }),
      before: combineStages(
        lifecycle.before,
        globalPlan.before,
        ownerPlan.before,
        selectStages(lifecycle, lifecycle.before, attached, methodsByMiddleware),
      ),
      after: combineStages(
        lifecycle.after,
        selectStages(lifecycle, lifecycle.after, attached, methodsByMiddleware),
        ownerPlan.after,
        globalPlan.after,
      ),
    };
  };

  for (const [handler, owner] of handlers) {
    const declaration = metadata.get(eventMetadata.declaration, handler);
    // Handlers without a public @On declaration are transport-owned lifecycle
    // plumbing (request/invocation envelopes): the handler class itself is
    // their key and they are never group-selected.
    const event = declaration?.key ?? handler;
    if (registered.has(event)) {
      throw new Error(`Multiple handlers for ${eventName(event)}`);
    }
    registered.add(event);
    addService(handler, owner);
    descriptors.push(descriptorFor(handler, owner, event, declaration));
  }
  replacements.finish();
  return descriptors;
}
