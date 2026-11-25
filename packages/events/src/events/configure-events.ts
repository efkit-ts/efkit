import type {
  MetadataReader,
  ModuleContribution,
  ModuleClass,
  ModuleGraph,
  ServiceClass,
} from "@effex/core/contracts";
import { LifecycleRunner } from "@effex/core/contracts";
import type {
  EventContext,
  EventHandler,
  EventLifecycle,
  EventLifecycles,
  EventModuleOptions,
  HandlerClass,
  MiddlewareClass,
  MiddlewareRegistration,
  RouteDefinition,
  StageMethod,
  EventKey,
} from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { EventBus } from "../services/event-bus.js";
import { errorRoutes } from "./error-routes-plan.js";
import { eventName } from "./event-name.js";
import { eventLifecycles } from "./lifecycles.js";
import { middlewareReplacements } from "./middleware-replacements.js";
import { ordered } from "./ordered.js";
import { prepareEventBus } from "./prepare-event-bus.js";
import { registeredHandlers } from "./registered-handlers.js";

function isHandler(value: unknown): value is EventHandler {
  return (
    typeof value === "object" &&
    value !== null &&
    "handle" in value &&
    typeof value.handle === "function"
  );
}

function addStageMethods(
  target: MiddlewareClass,
  prototype: object,
  metadata: MetadataReader,
  seen: Set<PropertyKey>,
  methods: StageMethod[],
): void {
  const constructor: unknown = Object.getOwnPropertyDescriptor(prototype, "constructor")?.value;
  const marked =
    typeof constructor === "function" && metadata.has(eventMetadata.middleware, constructor);
  for (const key of Reflect.ownKeys(prototype)) {
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const method: unknown = Object.getOwnPropertyDescriptor(prototype, key)?.value;
    if (typeof method !== "function" || !marked) {
      continue;
    }
    for (const { name: stage, ...order } of metadata.get(eventMetadata.methods, method) ?? []) {
      methods.push({ middleware: target, method: key, stage, ...order });
    }
  }
}

function methodsFor(target: MiddlewareClass, metadata: MetadataReader): StageMethod[] {
  if (!metadata.has(eventMetadata.middleware, target)) {
    throw new TypeError(`${target.name} must be marked with @Middleware()`);
  }
  const methods: StageMethod[] = [];
  const seen = new Set<PropertyKey>();
  let prototype: object | null = target.prototype;
  while (prototype && prototype !== Object.prototype) {
    addStageMethods(target, prototype, metadata, seen, methods);
    prototype = Object.getPrototypeOf(prototype);
  }
  return methods;
}

function attachParameters(method: StageMethod, registration: MiddlewareRegistration): StageMethod {
  return {
    ...method,
    ...("parameters" in registration ? { parameters: registration.parameters } : {}),
  };
}

function selectStages(
  lifecycle: EventLifecycle,
  names: readonly string[],
  registrations: readonly MiddlewareRegistration[],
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
  for (const registration of registrations) {
    const middleware = catalog.get(registration.middleware);
    if (!middleware) {
      throw new Error(`Missing middleware methods: ${registration.middleware.name}`);
    }
    const declared = middleware.get(lifecycle);
    if (!declared) {
      continue;
    }
    for (const [name, methods] of declared) {
      if (!selected.has(name)) {
        continue;
      }
      const group = stages.get(name) ?? [];
      for (const method of methods) {
        group.push(attachParameters(method, registration));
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

function middlewareCatalog(metadata: MetadataReader) {
  const services = new Map<ServiceClass, Set<ModuleClass>>();
  const addService = (service: ServiceClass, owner: ModuleClass): void => {
    const owners = services.get(service) ?? new Set();
    owners.add(owner);
    services.set(service, owners);
  };
  const methodsByMiddleware = new Map<
    MiddlewareClass,
    Map<EventLifecycle, Map<string, StageMethod[]>>
  >();
  const methods = (item: MiddlewareClass, owner: ModuleClass): void => {
    addService(item, owner);
    if (methodsByMiddleware.has(item)) {
      return;
    }
    const declared = methodsFor(item, metadata);
    if (!declared.length) {
      throw new Error(`${item.name} has no @OnStage methods`);
    }
    const indexed = new Map<EventLifecycle, Map<string, StageMethod[]>>();
    for (const method of declared) {
      const stages = indexed.get(method.lifecycle) ?? new Map<string, StageMethod[]>();
      const group = stages.get(method.stage) ?? [];
      group.push(method);
      stages.set(method.stage, group);
      indexed.set(method.lifecycle, stages);
    }
    methodsByMiddleware.set(item, indexed);
  };
  return { services, addService, methodsByMiddleware, methods };
}

function validateScopeOverlap(
  global: ReadonlyMap<MiddlewareClass, MiddlewareRegistration>,
  local: ReadonlyMap<ModuleClass, ReadonlyMap<MiddlewareClass, MiddlewareRegistration>>,
) {
  for (const [module, middleware] of local) {
    for (const item of middleware.keys()) {
      if (global.has(item)) {
        throw new Error(`${item.name} is registered globally and on ${module.name}`);
      }
    }
  }
}

function moduleMiddleware(
  graph: ModuleGraph,
  methods: ReturnType<typeof middlewareCatalog>["methods"],
) {
  const global = new Map<MiddlewareClass, MiddlewareRegistration>();
  const local = new Map<ModuleClass, Map<MiddlewareClass, MiddlewareRegistration>>();
  const owners = new Map<MiddlewareRegistration, ModuleClass>();
  for (const module of graph.modules) {
    for (const registration of graph.metadata.get(eventMetadata.attached, module) ?? []) {
      if (registration.replace) {
        continue;
      }
      const list =
        registration.scope === "global"
          ? global
          : (local.get(module) ?? new Map<MiddlewareClass, MiddlewareRegistration>());
      if (list.has(registration.middleware)) {
        throw new Error(
          `${registration.middleware.name} is registered more than once in the same scope`,
        );
      }
      list.set(registration.middleware, registration);
      owners.set(registration, module);
      if (registration.scope === "local") {
        local.set(module, list);
      }
      methods(registration.middleware, module);
    }
  }
  validateScopeOverlap(global, local);
  return { global, local, owners };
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
    if (registration.scope === "global") {
      throw new Error(`Global middleware must be declared on a module: ${handler.name}`);
    }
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

function validateMiddlewareStages(
  registrations: Iterable<MiddlewareRegistration>,
  lifecycles: ReadonlySet<EventLifecycle>,
  catalog: ReturnType<typeof middlewareCatalog>,
): void {
  for (const registration of registrations) {
    const declared = catalog.methodsByMiddleware.get(registration.middleware);
    if (!declared) {
      throw new Error(`Missing middleware methods: ${registration.middleware.name}`);
    }
    if (![...declared.keys()].some((lifecycle) => lifecycles.has(lifecycle))) {
      const stage = declared.values().next().value?.keys().next().value;
      throw new Error(`Unknown middleware stage: ${stage}`);
    }
  }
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
    if (
      declared.has(lifecycle) &&
      !catalog.methodsByMiddleware.get(registration.middleware)?.has(lifecycle)
    ) {
      throw new Error(
        `Middleware replacement "${registration.id}" has no hooks for ${handler.name}`,
      );
    }
  }
}

function routeDescriptors(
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
      const registrations = [...(local.get(owner)?.values() ?? [])];
      plan = {
        before: selectStages(lifecycle, lifecycle.before, registrations, methodsByMiddleware),
        after: selectStages(lifecycle, lifecycle.after, registrations, methodsByMiddleware),
      };
      plans.set(lifecycle, plan);
    }
    return plan;
  };

  const descriptorFor = (handler: HandlerClass, owner: ModuleClass, event: EventKey) => {
    const matcher = metadata.get(eventMetadata.matcher, handler);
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
    const order = metadata.get(eventMetadata.order, handler) ?? {};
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
    const declared = metadata.get(eventMetadata.event, handler);
    // Handlers without a public @On declaration are transport-owned lifecycle
    // plumbing (request/invocation envelopes): the handler class itself is
    // their key and they are never group-selected.
    const event = declared ?? handler;
    if (registered.has(event)) {
      throw new Error(`Multiple handlers for ${eventName(event)}`);
    }
    registered.add(event);
    addService(handler, owner);
    descriptors.push(descriptorFor(handler, owner, event));
  }
  replacements.finish();
  return descriptors;
}

interface EventBusPlan {
  readonly runner: LifecycleRunner;
  readonly tokens: readonly ServiceClass[];
  readonly descriptors: readonly RouteDefinition[];
  readonly eventModule: ModuleClass;
  readonly groups: readonly (readonly HandlerClass[])[];
  readonly errors: ReturnType<typeof errorRoutes>;
  readonly root: ModuleClass;
}

function buildEventBus(plan: EventBusPlan, instances: readonly unknown[]): EventBus {
  const { runner, tokens, descriptors, eventModule, groups, errors, root } = plan;
  const resolved = new Map(tokens.map((token, index) => [token, instances[index]]));
  const noParameters = Symbol("unparameterized middleware");
  const bound = new WeakMap<
    object,
    WeakMap<Function, Map<unknown, (context: EventContext<unknown>) => unknown>>
  >();
  const handlerFor = (token: HandlerClass): EventHandler<unknown> => {
    const instance = resolved.get(token);
    if (!isHandler(instance)) {
      throw new Error(`${token.name} must implement handle(context)`);
    }
    return instance;
  };
  const stageFor = (stage: RouteDefinition["before"][number]) => ({
    name: stage.name,
    hooks: stage.methods.map((declaration) => {
      const instance = resolved.get(declaration.middleware);
      if (!instance || typeof instance !== "object") {
        throw new Error(`Missing middleware instance: ${declaration.middleware.name}`);
      }
      const method: unknown = Reflect.get(instance, declaration.method);
      if (typeof method !== "function") {
        throw new TypeError(
          `${declaration.middleware.name}.${String(declaration.method)} must be a method`,
        );
      }
      let hooks = bound.get(instance);
      let variants = hooks?.get(method);
      const parameters = "parameters" in declaration ? declaration.parameters : noParameters;
      let hook = variants?.get(parameters);
      if (!hook) {
        const call: (context: EventContext<unknown>, parameters?: unknown) => unknown =
          Function.prototype.bind.call(method, instance);
        hook = parameters === noParameters ? call : (context) => call(context, parameters);
        if (!hooks) {
          hooks = new WeakMap();
          bound.set(instance, hooks);
        }
        if (!variants) {
          variants = new Map();
          hooks.set(method, variants);
        }
        variants.set(parameters, hook);
      }
      return hook;
    }),
  });
  return prepareEventBus({
    routes: new Map(
      descriptors.map((descriptor) => [
        descriptor.event,
        {
          handler: handlerFor(descriptor.handler),
          owner: descriptor.owner,
          before: descriptor.before.map(stageFor),
          after: descriptor.after.map(stageFor),
        },
      ]),
    ),
    runner,
    module: eventModule,
    matchers: new Map(
      descriptors.map(({ handler, event, matcher, order }) => [
        handler,
        { event, matcher, ...order },
      ]),
    ),
    groups,
    errors: {
      root,
      routes: new Map(
        [...errors].map(([owner, plan]) => [
          owner,
          [...plan.values()].map(({ handler, matches, fallback, order }) => ({
            handler: handlerFor(handler),
            matches,
            fallback,
            order,
          })),
        ]),
      ),
    },
  });
}

function eventContribution(
  services: ReadonlyMap<ServiceClass, ReadonlySet<ModuleClass>>,
  descriptors: readonly RouteDefinition[],
  eventModule: ModuleClass,
  groups: readonly (readonly HandlerClass[])[],
  errors: ReturnType<typeof errorRoutes>,
  root: ModuleClass,
): ModuleContribution {
  const tokens = [...services.keys()];
  return {
    ownedServices: [...services].flatMap(([service, owners]) =>
      [...owners].map((owner) => ({ owner, service })),
    ),
    grants: tokens.map((token) => ({ owner: eventModule, token })),
    provide: [
      {
        token: EventBus,
        inject: [LifecycleRunner, ...tokens],
        useFactory: (runner: LifecycleRunner, ...instances: unknown[]) =>
          buildEventBus(
            { runner, tokens, descriptors, eventModule, groups, errors, root },
            instances,
          ),
        dispose: (bus: EventBus) => bus.close(),
      },
    ],
  };
}

export function configureEvents(
  options: readonly EventModuleOptions[],
  graph: ModuleGraph,
  eventModule: ModuleClass,
): ModuleContribution {
  const handlers = registeredHandlers(options, graph, eventModule);
  const errors = errorRoutes(options, graph, eventModule, handlers);
  const lifecycles = eventLifecycles(options);
  const catalog = middlewareCatalog(graph.metadata);
  const replacements = middlewareReplacements(graph, handlers);
  const scopes = moduleMiddleware(graph, replacements.hasReplacements ? () => {} : catalog.methods);
  if (!replacements.hasReplacements) {
    validateMiddlewareStages(scopes.global.values(), lifecycles.declarations, catalog);
  }
  const descriptors = routeDescriptors(
    handlers,
    graph.metadata,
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
  return eventContribution(
    catalog.services,
    descriptors,
    eventModule,
    options.flatMap(({ handlers }) => (handlers ? [handlers] : [])),
    errors,
    graph.root,
  );
}
