import { LifecycleRunner } from "@effex/core/contracts";
import { EventBus } from "../services/event-bus.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { eventName } from "./event-name.js";
import { registeredHandlers } from "./registered-handlers.js";
import { eventLifecycles } from "./lifecycles.js";
import { errorRoutes } from "./error-routes.js";
import { ordered } from "./ordered.js";
import type {
  MetadataReader,
  ModuleContribution,
  ModuleClass,
  ModuleGraph,
  ServiceClass,
} from "@effex/core/contracts";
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
  for (const module of graph.modules) {
    for (const registration of graph.metadata.get(eventMetadata.attached, module) ?? []) {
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
      if (registration.scope === "local") {
        local.set(module, list);
      }
      methods(registration.middleware, module);
    }
  }
  validateScopeOverlap(global, local);
  return { global, local };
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

function routeDescriptors(
  handlers: ReadonlyMap<HandlerClass, ModuleClass>,
  metadata: MetadataReader,
  lifecycles: EventLifecycles,
  scopes: ReturnType<typeof moduleMiddleware>,
  catalog: ReturnType<typeof middlewareCatalog>,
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
  for (const [handler, owner] of handlers) {
    const lifecycle = lifecycles.handlers.get(handler) ?? lifecycles.fallback;
    const stages = ownerStages.get(owner) ?? new Set<EventLifecycle>();
    stages.add(lifecycle);
    ownerStages.set(owner, stages);
  }
  for (const [owner, middleware] of local) {
    const stages = ownerStages.get(owner) ?? new Set([lifecycles.fallback]);
    validateMiddlewareStages(middleware.values(), stages, catalog);
  }
  for (const [handler, owner] of handlers) {
    const event = metadata.get(eventMetadata.event, handler);
    const matcher = metadata.get(eventMetadata.matcher, handler);
    if (!event) {
      throw new Error(`${handler.name} is missing @On`);
    }
    if (registered.has(event)) {
      throw new Error(`Multiple handlers for ${eventName(event)}`);
    }
    registered.add(event);
    addService(handler, owner);
    const lifecycle = lifecycles.handlers.get(handler) ?? lifecycles.fallback;
    let globalPlan = globalStages.get(lifecycle);
    if (!globalPlan) {
      globalPlan = {
        before: selectStages(
          lifecycle,
          lifecycle.before,
          [...global.values()],
          methodsByMiddleware,
        ),
        after: selectStages(lifecycle, lifecycle.after, [...global.values()], methodsByMiddleware),
      };
      globalStages.set(lifecycle, globalPlan);
    }
    let ownerPlans = moduleStages.get(owner);
    if (!ownerPlans) {
      ownerPlans = new Map();
      moduleStages.set(owner, ownerPlans);
    }
    let ownerPlan = ownerPlans.get(lifecycle);
    if (!ownerPlan) {
      const registrations = [...(local.get(owner)?.values() ?? [])];
      ownerPlan = {
        before: selectStages(lifecycle, lifecycle.before, registrations, methodsByMiddleware),
        after: selectStages(lifecycle, lifecycle.after, registrations, methodsByMiddleware),
      };
      ownerPlans.set(lifecycle, ownerPlan);
    }
    const attached = handlerMiddleware(handler, owner, metadata, scopes, methods);
    validateMiddlewareStages(attached, new Set([lifecycle]), catalog);
    descriptors.push({
      event,
      matcher,
      handler,
      owner,
      order: metadata.get(eventMetadata.order, handler) ?? {},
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
    });
  }
  return descriptors;
}

function buildEventBus(
  runner: LifecycleRunner,
  tokens: readonly ServiceClass[],
  descriptors: readonly RouteDefinition[],
  instances: readonly unknown[],
  eventModule: ModuleClass,
  groups: readonly (readonly HandlerClass[])[],
  errors: ReturnType<typeof errorRoutes>,
  root: ModuleClass,
): EventBus {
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
    hookNames: stage.methods.map(
      (declaration) => `${declaration.middleware.name}.${String(declaration.method)}`,
    ),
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
  return new EventBus(
    new Map(
      descriptors.map((descriptor) => [
        descriptor.event,
        {
          handler: handlerFor(descriptor.handler),
          owner: descriptor.owner,
          handlerName: `${descriptor.handler.name}.handle`,
          before: descriptor.before.map(stageFor),
          after: descriptor.after.map(stageFor),
        },
      ]),
    ),
    runner,
    eventModule,
    new Map(
      descriptors.map(({ handler, event, matcher, order }) => [
        handler,
        { event, matcher, ...order },
      ]),
    ),
    groups,
    {
      root,
      routes: new Map(
        [...errors].map(([owner, plan]) => [
          owner,
          [...plan.values()].map(({ handler, matches, priority, order }) => ({
            name: handler.name,
            handler: handlerFor(handler),
            matches,
            priority,
            order,
          })),
        ]),
      ),
    },
  );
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
          buildEventBus(runner, tokens, descriptors, instances, eventModule, groups, errors, root),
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
  const scopes = moduleMiddleware(graph, catalog.methods);
  validateMiddlewareStages(scopes.global.values(), lifecycles.declarations, catalog);
  const descriptors = routeDescriptors(handlers, graph.metadata, lifecycles, scopes, catalog);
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
