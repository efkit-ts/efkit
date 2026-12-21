import type {
  LifecycleRunner,
  ModuleClass,
  ModuleEffectContext,
  OperationScope,
  ServiceClass,
} from "@efkit/core/contracts";
import type { EventBus } from "../services/event-bus.js";
import type {
  ErrorRoutes,
  EventContext,
  EventHandler,
  HandlerClass,
  RouteDefinition,
} from "../types/events.js";
import { prepareEventBus } from "./prepare-event-bus.js";

function isHandler(value: unknown): value is EventHandler {
  return (
    typeof value === "object" &&
    value !== null &&
    "handle" in value &&
    typeof value.handle === "function"
  );
}

export interface EventBusPlan {
  readonly runner: LifecycleRunner;
  readonly tokens: readonly ServiceClass[];
  readonly descriptors: readonly RouteDefinition[];
  readonly eventModule?: ModuleClass | undefined;
  readonly groups: readonly (readonly HandlerClass[])[];
  readonly errors: ErrorRoutes;
  readonly root: ModuleClass;
  readonly operations?: OperationScope;
  readonly contexts?: ModuleEffectContext;
  /** The application-wide ceiling in milliseconds; folded into every route's budget. */
  readonly timeout?: number | undefined;
}

export function buildEventBus(plan: EventBusPlan, instances: readonly unknown[]): EventBus {
  const {
    runner,
    tokens,
    descriptors,
    eventModule,
    groups,
    errors,
    root,
    operations,
    contexts,
    timeout,
  } = plan;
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
    operations,
    contexts,
    timeout,
    routes: new Map(
      descriptors.map((descriptor) => [
        descriptor.event,
        {
          handler: handlerFor(descriptor.handler),
          ...(descriptor.owner === undefined ? {} : { owner: descriptor.owner }),
          ...(descriptor.timeout === undefined ? {} : { timeout: descriptor.timeout }),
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
          [...plan.values()].map(({ handler, matches }) => ({
            handler: handlerFor(handler),
            matches,
          })),
        ]),
      ),
    },
  });
}
