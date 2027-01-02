import type {
  LifecycleRunner,
  ModuleClass,
  ModuleEffectContext,
  OperationScope,
  ServiceClass,
} from "@efkit/core/contracts";
import type * as Duration from "effect/Duration";
import { metadata } from "@efkit/core/extension";
import type { EventBus } from "../services/event-bus.js";
import type {
  ErrorMatch,
  ErrorRouteDefinition,
  EventDeclaration,
  EventLifecycle,
  HandlerClass,
  MiddlewareClass,
  MiddlewareRegistration,
  RouteDefinition,
  StageMethod,
} from "../types/events.js";
import { eventMetadata } from "../metadata/metadata-keys.js";
import { createLifecycleRunner } from "../services/create-lifecycle-runner.js";
import { AnyLifecycle } from "./any-lifecycle.js";
import { buildEventBus } from "./build-event-bus.js";
import { methodsFor } from "./methods-for.js";
import { ordered } from "./ordered.js";
import { toBudget } from "./to-budget.js";

/** One explicit middleware entry of a standalone bus: a class, or a class with its parameters. */
export type BusMiddlewareEntry =
  | MiddlewareClass
  | { readonly middleware: MiddlewareClass; readonly parameters?: unknown };

export interface CreateBusOptions {
  readonly handlers?: readonly HandlerClass[];
  readonly middleware?: readonly BusMiddlewareEntry[];
  readonly errorHandlers?: readonly HandlerClass[];
  readonly timeout?: Duration.Input;
  readonly module?: ModuleClass;
  readonly runner?: LifecycleRunner;
  readonly operations?: OperationScope;
  readonly contexts?: ModuleEffectContext;
}

function assertLifecycle(lifecycle: EventLifecycle): void {
  if (
    !lifecycle ||
    !Array.isArray(lifecycle.before) ||
    !Array.isArray(lifecycle.after) ||
    [...lifecycle.before, ...lifecycle.after].some((stage) => typeof stage !== "string")
  ) {
    throw new TypeError("Event bus lifecycle requires before and after stage arrays");
  }
  const stages = [...lifecycle.before, ...lifecycle.after];
  if (stages.some((stage) => !stage.trim()) || new Set(stages).size !== stages.length) {
    throw new Error("Event lifecycle stages must be nonempty and unique");
  }
}

interface MiddlewareBinding {
  readonly middleware: MiddlewareClass;
  readonly parameters?: unknown;
}

function middlewareMethods(
  entries: readonly MiddlewareBinding[],
  lifecycle: EventLifecycle,
): StageMethod[] {
  const methods: StageMethod[] = [];
  for (const entry of entries) {
    const middleware = entry.middleware;
    if (typeof middleware !== "function") {
      throw new TypeError("Event bus middleware entries must be middleware classes");
    }
    const declared = methodsFor(middleware, metadata);
    const matching = declared.flatMap((method) =>
      method.lifecycle === lifecycle
        ? [method]
        : method.lifecycle === AnyLifecycle
          ? (method.stage === "before" ? lifecycle.before : lifecycle.after).map((stage) => ({
              ...method,
              stage,
            }))
          : [],
    );
    if (
      !declared.some(
        (method) => method.lifecycle === lifecycle || method.lifecycle === AnyLifecycle,
      )
    ) {
      throw new Error(`Unknown middleware stage: ${declared[0]?.stage}`);
    }
    const parameters = "parameters" in entry;
    for (const method of matching) {
      methods.push(parameters ? { ...method, parameters: entry.parameters } : method);
    }
  }
  return methods;
}

function explicitBindings(entries: readonly BusMiddlewareEntry[]): MiddlewareBinding[] {
  return entries.map((entry) =>
    typeof entry === "function"
      ? { middleware: entry }
      : {
          middleware: entry.middleware,
          ...("parameters" in entry ? { parameters: entry.parameters } : {}),
        },
  );
}

function attachedBindings(handler: HandlerClass): MiddlewareBinding[] {
  const attached: readonly MiddlewareRegistration[] =
    metadata.get(eventMetadata.attached, handler) ?? [];
  return attached
    .filter((registration) => !registration.replace)
    .map((registration) => ({
      middleware: registration.middleware,
      ...("parameters" in registration ? { parameters: registration.parameters } : {}),
    }));
}

function stagePlan(
  names: readonly string[],
  methods: readonly StageMethod[],
): RouteDefinition["before"] {
  return names.map((name) => ({
    name,
    methods: ordered(methods.filter((method) => method.stage === name)),
  }));
}

/**
 * Builds a standalone in-process bus from decorated handler and middleware
 * classes, without `EventModule`, an application or a module graph. Each bus
 * owns the handler and middleware instances it creates.
 */
export function createBus(lifecycle: EventLifecycle, options: CreateBusOptions = {}): EventBus {
  assertLifecycle(lifecycle);
  const handlers = options.handlers ?? [];
  const middleware = options.middleware ?? [];
  const errorHandlers = options.errorHandlers ?? [];
  for (const handler of handlers) {
    if (typeof handler !== "function") {
      throw new TypeError("Event bus handlers must be handler classes");
    }
  }
  for (const handler of errorHandlers) {
    if (typeof handler !== "function") {
      throw new TypeError("Event bus error handlers must be handler classes");
    }
  }
  const root = (options.module ?? class EventBusRoot {}) as ModuleClass;
  const globalBindings = explicitBindings(middleware);
  const globalMethods = middlewareMethods(globalBindings, lifecycle);
  const attached = new Map<HandlerClass, readonly MiddlewareBinding[]>();
  for (const handler of handlers) {
    const bindings = attachedBindings(handler);
    attached.set(handler, bindings);
    globalBindings.push(...bindings);
  }

  const tokens: ServiceClass[] = [];
  const instances: unknown[] = [];
  const built = new Map<ServiceClass, unknown>();
  const instanceOf = (token: ServiceClass): unknown => {
    if (built.has(token)) {
      return built.get(token);
    }
    const instance = new (token as new () => unknown)();
    built.set(token, instance);
    tokens.push(token);
    instances.push(instance);
    return instance;
  };
  for (const entry of globalBindings) {
    instanceOf(entry.middleware);
  }
  for (const handler of handlers) {
    instanceOf(handler);
  }
  for (const handler of errorHandlers) {
    instanceOf(handler);
  }

  const descriptors: RouteDefinition[] = handlers.map((handler) => {
    const declaration = metadata.get(eventMetadata.declaration, handler) as
      | EventDeclaration
      | undefined;
    const localMethods = middlewareMethods(attached.get(handler) ?? [], lifecycle);
    return {
      event: declaration?.key ?? handler,
      matcher: declaration?.matcher,
      handler,
      ...(options.module === undefined ? {} : { owner: options.module }),
      order: declaration?.order ?? {},
      ...(declaration?.timeout === undefined ? {} : { timeout: declaration.timeout }),
      before: stagePlan(lifecycle.before, [...globalMethods, ...localMethods]),
      after: stagePlan(lifecycle.after, [...localMethods, ...globalMethods]),
    };
  });

  const errors: Map<ModuleClass, Map<HandlerClass, ErrorRouteDefinition>> = new Map();
  if (errorHandlers.length > 0) {
    errors.set(
      root,
      new Map(
        errorHandlers.map((handler) => {
          const declared = metadata.get(eventMetadata.errorMatch, handler) as
            | ErrorMatch
            | undefined;
          return [handler, { handler, matches: declared?.matches ?? (() => true) }];
        }),
      ),
    );
  }

  return buildEventBus(
    {
      runner: options.runner ?? createLifecycleRunner(),
      tokens,
      descriptors,
      ...(options.module === undefined ? {} : { eventModule: options.module }),
      groups: [],
      errors,
      root,
      ...(options.operations === undefined ? {} : { operations: options.operations }),
      ...(options.contexts === undefined ? {} : { contexts: options.contexts }),
      timeout:
        options.timeout === undefined ? undefined : toBudget(options.timeout, "Event bus timeout"),
    },
    instances,
  );
}
