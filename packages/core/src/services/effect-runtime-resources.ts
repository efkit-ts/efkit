import { Context, Effect, Exit, Layer, Option, Scope } from "effect";
import type {
  ModuleDefinition,
  ModuleClass,
  ProviderPlan,
  RuntimeResources,
  RuntimeServices,
  Token,
} from "../types/core.js";
import type { PreparedRuntime, StartupDefinition } from "../types/staged-runtime.js";
import { createDeclarationQueue } from "../composition/declaration-queue.js";
import { discoverInitHooks } from "../composition/discover-init-hooks.js";
import { isConfiguredModule } from "../composition/is-configured-module.js";
import { resolveModuleOptions } from "../composition/resolve-module-options.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { planProviders } from "../providers/plan-providers.js";
import { tokenName } from "../providers/token-name.js";
import { validateApplicationDependencies } from "../providers/validate-application-dependencies.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { CurrentLifecycle } from "./current-lifecycle.js";
import { providerLayer } from "./effect-provider-layer.js";
import { createRuntimeSession } from "./effect-runtime-session.js";
import { LoggingService } from "./logging-service.js";

function validateNativeInjections(
  declaration: { readonly inject?: readonly Token[]; readonly owner: ModuleClass },
  plans: ReadonlyMap<Token, ProviderPlan>,
  session: ReturnType<typeof createRuntimeSession>,
): void {
  const owners = new Set([declaration.owner]);
  for (const token of declaration.inject ?? []) {
    if (!plans.has(token)) {
      session.layerValue(token, owners);
    }
  }
}

function prepareNativeLayers(
  definition: ModuleDefinition,
  plans: ReadonlyMap<Token, ProviderPlan>,
  session: ReturnType<typeof createRuntimeSession>,
  acquire: (plan: ProviderPlan) => Effect.Effect<void, unknown>,
) {
  return Effect.gen(function* () {
    for (const plan of definition.providers) {
      if ("useLayer" in plan.provider) {
        yield* acquire(plan);
      }
    }
    for (const plan of definition.providers) {
      for (const token of plan.dependencies) {
        if (!plans.has(token)) {
          session.layerValue(token, plan.owners);
        }
      }
    }
    for (const declaration of definition.loggerInstalls ?? []) {
      validateNativeInjections(declaration, plans, session);
    }
  });
}

type AcquireConsumer = ProviderPlan | ModuleClass;

/** Resolves a token a factory read: acquires its provider when needed, then returns its value. */
type AcquireResolve = (token: Token, consumer: AcquireConsumer) => Effect.Effect<unknown, unknown>;

/** Demands plans the acquisition does not hold yet; set only before init. */
type AcquireDemand = (token: Token, consumer: AcquireConsumer) => readonly ProviderPlan[];

function ownersOf(consumer: AcquireConsumer): ReadonlySet<ModuleClass> | undefined {
  return typeof consumer === "function" ? new Set([consumer]) : consumer.owners;
}

function createAcquisition(
  definition: ModuleDefinition,
  scope: Scope.Closeable,
  config: ConfigService,
  logging: LoggingService,
  environment: Context.Context<never>,
  bootstrap = false,
) {
  const keys = new Map<Token, Context.Key<never, unknown>>();
  const memo = Layer.makeMemoMapUnsafe();
  const session = createRuntimeSession(definition, scope, keys, config, logging, memo, bootstrap);
  let provided = Context.merge(environment, Context.merge(config.context(), logging.context()));
  const committed = new Map<Token, ProviderPlan>();
  const planned = new Map<Token, ProviderPlan>();
  /** Tokens whose build is in progress, outermost first. */
  const acquiring: Token[] = [];
  let demand: AcquireDemand | undefined;
  const managed = (id: string): Token | undefined =>
    serviceKeys.tokenOf(id) ??
    [...planned.keys()].find((token) => Context.isKey(token) && token.key === id);
  const allocate = (plans: readonly ProviderPlan[]): void => {
    for (const plan of plans) {
      const { token } = plan.provider;
      planned.set(token, plan);
      if (!keys.has(token)) {
        const key = Context.Service<never, unknown>(`efkit/provider/${keys.size}`);
        keys.set(token, key);
        session.indexKey(token, key);
      }
    }
  };
  /**
   * A factory or native Layer may acquire other providers while it builds, so it builds in a scope
   * registered once it completes: releases then run in reverse completion order. A class or value
   * provider starts after everything it needs is registered and builds into `scope` directly.
   */
  const acquire = (plan: ProviderPlan): Effect.Effect<void, unknown> => {
    const token = plan.provider.token;
    const key = keys.get(token);
    if (committed.has(token)) {
      return Effect.void;
    }
    if (!key) {
      return Effect.die(new Error("Missing provider key"));
    }
    const start = acquiring.lastIndexOf(token);
    if (start !== -1) {
      return Effect.fail(
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        new Error(
          `Provider cycle: ${[...acquiring.slice(start), token].map(tokenName).join(" -> ")}`,
        ),
      );
    }
    const nested = "useLayer" in plan.provider || plan.input?.kind === "factory";
    const child = nested ? Scope.makeUnsafe() : scope;
    acquiring.push(token);
    // Ordered plans acquire dependencies first; only an out-of-order read needs them on demand.
    const dependencies = plan.dependencies;
    const pending = dependencies.every((dependency) => committed.has(dependency))
      ? undefined
      : Effect.forEach(dependencies, (dependency) => ensure(dependency, plan));
    const build = Effect.gen(function* () {
      // A factory acquires what it reads while it runs, through the same path.
      if (pending) {
        yield* pending;
      }
      const added = yield* Layer.buildWithMemoMap(
        providerLayer(plan, key, session.readDependency, memo, {
          resolve: (read) => ensure(read, plan),
          resolveNow: (read) =>
            committed.has(read) ? { value: session.readDependency(read, plan.owners) } : undefined,
          managed,
        }),
        memo,
        child,
      ).pipe(
        Effect.updateContext((_context: Context.Context<never>) =>
          session.projectContext(plan.owners, environment),
        ),
      );
      const value = Context.get(added, key);
      try {
        session.commit(plan, value);
      } catch (error) {
        return yield* Effect.fail(error);
      }
      provided = Context.add(provided, key, value);
      if (Context.isKey(plan.provider.token)) {
        provided = Context.add(provided, plan.provider.token, value);
      }
      if (nested) {
        yield* Scope.addFinalizerExit(scope, (exit) => Scope.close(child as Scope.Closeable, exit));
      }
      committed.set(token, plan);
      acquiring.pop();
    });
    return nested
      ? build.pipe(
          Effect.onExit((exit) =>
            Exit.isFailure(exit)
              ? Effect.gen(function* () {
                  yield* Scope.close(child as Scope.Closeable, exit);
                  const index = acquiring.lastIndexOf(token);
                  if (index !== -1) {
                    acquiring.splice(index, 1);
                  }
                })
              : Effect.void,
          ),
        )
      : build;
  };
  /** A token with no plan: its committed value, else the ambient service the caller's context holds. */
  const readUnplanned = (token: Token, owners: ReadonlySet<ModuleClass> | undefined) =>
    Effect.flatMap(Effect.context<never>(), (context) =>
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => {
          try {
            return session.readDependency(token, owners);
          } catch (error) {
            // A key no Efkit provider or Layer owns may still be an ambient service of the caller.
            const ambient = Context.isKey(token)
              ? Context.getOption(context, token)
              : Option.none();
            if (Option.isNone(ambient)) {
              throw error;
            }
            return ambient.value;
          }
        },
        catch: (error) => error,
      }),
    );
  /** Resolves a token a factory read: acquires its provider when needed, then returns its value. */
  const ensure: AcquireResolve = (token, consumer) => {
    const owners = ownersOf(consumer);
    return Effect.suspend(() => {
      let target: ProviderPlan | undefined;
      try {
        target = planned.get(token);
        if (!target && demand) {
          allocate(demand(token, consumer));
          target = planned.get(token);
        }
        if (target) {
          for (const owner of owners ?? []) {
            if (!canAccessProvider(owner, target.owners, session.graph(), target.receivers)) {
              throw new Error(`${owner.name} cannot access provider: ${tokenName(token)}`);
            }
          }
        }
      } catch (error) {
        return Effect.fail(error);
      }
      if (!target) {
        return readUnplanned(token, owners);
      }
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const read = Effect.try({
        try: () => session.readDependency(token, owners),
        catch: (error) => error,
      });
      return committed.has(token) ? read : Effect.flatMap(acquire(target), () => read);
    });
  };
  const finish = (definition: ModuleDefinition) =>
    Effect.gen(function* () {
      allocate(definition.providers);
      const plans = new Map(definition.providers.map((plan) => [plan.provider.token, plan]));
      function required(token: Token, result: Set<Token>): void {
        if (result.has(token)) {
          return;
        }
        const plan = plans.get(token);
        if (!plan) {
          session.layerValue(token);
          return;
        }
        for (const dependency of plan.dependencies) {
          required(dependency, result);
        }
        result.add(token);
      }
      yield* prepareNativeLayers(definition, plans, session, acquire);
      for (const declaration of definition.loggerInstalls ?? []) {
        const needed = new Set<Token>();
        for (const token of declaration.inject ?? []) {
          required(token, needed);
        }
        for (const plan of definition.providers) {
          if (needed.has(plan.provider.token) && !committed.has(plan.provider.token)) {
            yield* acquire(plan);
          }
        }
        const owners = new Set([declaration.owner]);
        const dependencies = (declaration.inject ?? []).map((token) => {
          const key = keys.get(token);
          return key
            ? session.scopedDependency(token, Context.get(provided, key), owners)
            : session.layerValue(token, owners);
        });
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        const layer = yield* Effect.try({
          try: () => Reflect.apply(declaration.useFactory, undefined, dependencies),
          catch: (error) => error,
        });
        if (!Layer.isLayer(layer)) {
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          return yield* Effect.fail(new TypeError("Logger factory must return a Layer"));
        }
        const ownersEnvironment = Context.makeUnsafe<unknown>(
          new Map(Context.merge(provided, session.contextFor(owners)).mapUnsafe),
        );
        // The Layer installs its providers through LoggingService; its output is not shared.
        yield* Layer.buildWithMemoMap(layer, memo, scope).pipe(
          Effect.updateContext((_context: Context.Context<never>) => ownersEnvironment),
        );
      }
      for (const plan of definition.providers) {
        if (!committed.has(plan.provider.token)) {
          yield* acquire(plan);
        }
      }
      return session.attach(
        bootstrap
          ? Context.omit(Scope.Scope, CurrentLifecycle, Layer.CurrentMemoMap)(provided)
          : provided,
      );
    });
  return {
    session,
    allocate,
    acquire,
    ensure,
    managed,
    onDemand(resolver: AcquireDemand | undefined) {
      demand = resolver;
    },
    finish,
    committed,
  };
}

function validateInitInstance(
  module: ModuleClass,
  instance: unknown,
  expected: ((...args: never[]) => unknown) | undefined,
): void {
  if (!instance || typeof instance !== "object") {
    throw new TypeError(`${module.name} must construct a module instance`);
  }
  if (Object.hasOwn(instance, "onStartupInit")) {
    throw new TypeError(`${module.name}.onStartupInit must be a prototype method`);
  }
  let prototype: object | null = Object.getPrototypeOf(instance);
  while (prototype && prototype !== Object.prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, "onStartupInit");
    if (descriptor) {
      if (!("value" in descriptor) || descriptor.value !== expected) {
        throw new TypeError(`${module.name}.onStartupInit does not match the discovered method`);
      }
      return;
    }
    prototype = Object.getPrototypeOf(prototype);
  }
  if (expected) {
    throw new TypeError(`${module.name}.onStartupInit does not match the discovered method`);
  }
}

function sameOwners(
  first: ReadonlySet<ModuleClass> | undefined,
  second: ReadonlySet<ModuleClass> | undefined,
): boolean {
  if (first === undefined || second === undefined) {
    return first === second;
  }
  return first.size === second.size && [...first].every((owner) => second.has(owner));
}

export class EffectRuntimeResources implements RuntimeResources {
  open(definition: ModuleDefinition): Promise<RuntimeServices> {
    return Effect.runPromise(this.openEffect(definition));
  }
  openEffect(
    definition: ModuleDefinition,
    resourceScope?: Scope.Closeable,
  ): Effect.Effect<RuntimeServices, unknown> {
    return Effect.suspend(() => {
      const scope = resourceScope ?? Scope.makeUnsafe("sequential");
      return Effect.gen(function* () {
        const inherited = yield* ApplicationConfig;
        const config = yield* ConfigService.make(
          definition.applicationConfig ?? inherited,
          definition.configuration?.get(definition.graph.root),
        );
        const environment = Context.merge(yield* Effect.context<never>(), config.context());
        const logging = new LoggingService(environment);
        const acquisition = createAcquisition(definition, scope, config, logging, environment);
        return yield* acquisition.finish(definition);
      }).pipe(
        Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void)),
      );
    });
  }

  prepareEffect(
    startup: StartupDefinition,
    scope: Scope.Closeable,
  ): Effect.Effect<PreparedRuntime, unknown> {
    return Effect.gen(function* () {
      const inherited = yield* ApplicationConfig;
      const config = yield* ConfigService.make(startup.applicationConfig ?? inherited);
      const environment = Context.merge(yield* Effect.context<never>(), config.context());
      const logging = new LoggingService(environment);
      const definition: ModuleDefinition = {
        graph: startup.graph,
        providers: [],
        readonlyTokens: startup.readonlyTokens,
        globals: startup.globals,
      };
      const acquisition = createAcquisition(definition, scope, config, logging, environment, true);
      const { session } = acquisition;
      // Before init, a factory read with no plan yet is demanded like a declared dependency.
      acquisition.onDemand((token, consumer) => {
        const owner =
          typeof consumer === "function"
            ? consumer
            : (consumer.owners?.values().next().value ?? startup.graph.root);
        const requester = `${typeof consumer === "function" ? consumer.name : tokenName(consumer.provider.token)} factory`;
        return startup.planner.demand([{ owner, token, requester }], true);
      });
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const initial = yield* Effect.try({
        try: () => {
          const initHooks = discoverInitHooks(startup.graph.modules);
          const demands = startup.graph.uses.flatMap(({ owner, module, options }) =>
            isConfiguredModule(options)
              ? options.inject.map((token) => ({
                  owner,
                  token,
                  requester: `${owner.name} configuration for ${module.name}`,
                }))
              : [],
          );
          return { initHooks, plans: startup.planner.demand(demands, true) };
        },
        catch: (error) => error,
      });
      acquisition.allocate(initial.plans);
      for (const plan of initial.plans) {
        yield* acquisition.acquire(plan);
      }

      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const resolved = yield* Effect.try({
        try: () => {
          return resolveModuleOptions(
            startup.graph,
            startup.rootConfiguration,
            (owner, token) => session.getFor(owner, token),
            true,
          );
        },
        catch: (error) => error,
      });
      const configuration = resolved.configuration;
      session.setConfiguration(resolved.graph, configuration);
      startup.setResolvedGraph(resolved.graph);
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const initPlans = yield* Effect.try({
        try: () =>
          startup.planner.demand(
            [...initial.initHooks.keys()].map((module) => ({
              owner: module,
              token: module,
              requester: `${module.name}.onStartupInit`,
            })),
          ),
        catch: (error) => error,
      });
      acquisition.allocate(initPlans);
      for (const plan of initPlans) {
        yield* acquisition.acquire(plan);
      }
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      yield* Effect.try({
        try: () => {
          for (const [module, method] of initial.initHooks) {
            validateInitInstance(module, session.getFor(module, module), method);
          }
        },
        catch: (error) => error,
      });

      const getFor = <T>(owner: ModuleClass, token: Token<T>): T => session.getFor(owner, token);
      const queue = createDeclarationQueue(
        resolved.graph,
        startup.readonlyTokens,
        getFor,
        resolved.configs,
      );
      let commitStarted = false;
      const closeEffect = () => {
        if (!session.services.closeEffect) {
          throw new Error("Missing runtime close operation");
        }
        return session.services.closeEffect();
      };
      return {
        graph: resolved.graph,
        configs: resolved.configs,
        initHooks: initial.initHooks,
        hasProviderDeclarations: startup.hasProviderDeclarations,
        applicationConfig: config.snapshot,
        getFor,
        contextFor(owner: ModuleClass) {
          if (!session.services.contextFor) {
            throw new Error("Missing runtime context operation");
          }
          return session.services.contextFor(owner);
        },
        projectContext(owner: ModuleClass, context: Context.Context<never>) {
          return session.projectContext(new Set([owner]), context);
        },
        hookContext(owner, base, declaring) {
          return queue.hookContext(owner, base, declaring);
        },
        closeEffect,
        commitEffect() {
          return Effect.suspend(() => {
            if (commitStarted) {
              // @effect-diagnostics-next-line globalErrorInEffectFailure:off
              return Effect.fail(new Error("Module declarations have already been committed"));
            }
            commitStarted = true;
            return Effect.gen(function* () {
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              const next = yield* Effect.try({
                try: () => {
                  const staged = queue.seal(startup.providers, startup.implicitProviders);
                  const plans = planProviders(
                    staged.providers,
                    staged.graph,
                    startup.planner.cache,
                  );
                  const winners = new Map(plans.map((plan) => [plan.provider.token, plan]));
                  for (const [token, acquired] of acquisition.committed) {
                    const winner = winners.get(token);
                    if (
                      !winner ||
                      winner.provider !== acquired.provider ||
                      !sameOwners(winner.owners, acquired.owners)
                    ) {
                      throw new Error(
                        `Cannot replace acquired bootstrap provider: ${tokenName(token)}`,
                      );
                    }
                  }
                  validateApplicationDependencies(staged.loggerInstalls, plans, staged.graph);
                  return { ...staged, plans };
                },
                catch: (error) => error,
              });
              const finalDefinition: ModuleDefinition = {
                graph: next.graph,
                providers: next.plans,
                configuration,
                readonlyTokens: startup.readonlyTokens,
                globals: startup.globals,
                loggerInstalls: next.loggerInstalls,
                ...(startup.applicationConfig
                  ? { applicationConfig: startup.applicationConfig }
                  : {}),
              };
              session.committing(next.graph);
              startup.setResolvedGraph(next.graph);
              acquisition.onDemand(undefined);
              const services = yield* acquisition.finish(finalDefinition);
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              yield* Effect.try({
                try: () => {
                  for (const module of next.graph.modules) {
                    validateInitInstance(
                      module,
                      services.getFor(module, module),
                      initial.initHooks.get(module),
                    );
                  }
                },
                catch: (error) => error,
              });
              return { definition: finalDefinition, services };
            }).pipe(Effect.onExit((exit) => (Exit.isFailure(exit) ? closeEffect() : Effect.void)));
          });
        },
      } satisfies PreparedRuntime;
    }).pipe(
      Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void)),
    );
  }
}
