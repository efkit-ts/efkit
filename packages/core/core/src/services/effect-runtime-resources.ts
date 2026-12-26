import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import type { ApplicationSettings } from "../types/configuration.js";
import type {
  ModuleDefinition,
  ModuleClass,
  RuntimeResources,
  RuntimeServices,
  Token,
} from "../types/core.js";
import type { PreparedRuntime, StartupDefinition } from "../types/staged-runtime.js";
import { createDeclarationQueue } from "../composition/declaration-queue.js";
import { discoverInitHooks } from "../composition/discover-init-hooks.js";
import { resolveModuleOptionsEffect } from "../composition/resolve-module-options-effect.js";
import { resolveSettings } from "../configuration/resolve-settings.js";
import { ConfigModule } from "../modules/config.module.js";
import { planProviders } from "../providers/plan-providers.js";
import { tokenName } from "../providers/token-name.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { LoggingService } from "./logging-service.js";
import { createAcquisition } from "./runtime-acquisition.js";
import { runtimeConsumer, type AcquireDemand } from "./runtime-consumer.js";

function demandFrom(startup: StartupDefinition): AcquireDemand {
  return (token, consumer) => {
    let requester: string;
    if (typeof consumer === "function") {
      requester = `${consumer.name} factory`;
    } else if ("provider" in consumer) {
      requester = `${tokenName(consumer.provider.token)} factory`;
    } else {
      requester = consumer.requester;
    }
    return startup.planner.demand(
      [
        {
          owner: runtimeConsumer.ownerOf(consumer) ?? startup.graph.root,
          token,
          requester,
        },
      ],
      true,
    );
  };
}

function configuredSettings(
  startup: StartupDefinition,
  base: ApplicationSettings,
): Effect.Effect<ApplicationSettings, unknown> {
  const use = startup.graph.uses.find((candidate) => candidate.module === ConfigModule);
  if (!use) {
    return Effect.succeed(base);
  }
  return Effect.acquireUseRelease(
    Effect.sync(() => Scope.makeUnsafe("sequential")),
    (scope) =>
      Effect.gen(function* () {
        const config = yield* ConfigService.make(base);
        const environment = Context.merge(yield* Effect.context<never>(), config.context());
        const definition: ModuleDefinition = {
          graph: startup.graph,
          providers: [],
          readonlyTokens: startup.readonlyTokens,
        };
        const acquisition = createAcquisition(
          definition,
          scope,
          config,
          new LoggingService(environment),
          environment,
          true,
        );
        acquisition.onDemand(demandFrom(startup));
        const requester = `${use.owner.name} configuration`;
        return yield* resolveSettings(use, base, {
          ensure: (token) =>
            Effect.flatMap(acquisition.ensure(token, { owner: use.owner, requester }), (value) =>
              Effect.as(acquisition.assertStartupRead(requester, token), value),
            ),
          managed: acquisition.managed,
        });
      }),
    (scope, exit) => Scope.close(scope, exit),
  );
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
      const base = startup.applicationConfig ?? inherited;
      const settings = yield* configuredSettings(startup, base);
      const config = yield* ConfigService.make(settings);
      const environment = Context.merge(yield* Effect.context<never>(), config.context());
      const logging = new LoggingService(environment);
      const definition: ModuleDefinition = {
        graph: startup.graph,
        providers: [],
        readonlyTokens: startup.readonlyTokens,
      };
      const acquisition = createAcquisition(definition, scope, config, logging, environment, true);
      const { session } = acquisition;
      // Before init, a factory read with no plan yet is demanded like a declared dependency.
      acquisition.onDemand(demandFrom(startup));
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      const initial = yield* Effect.try({
        try: () => {
          // Option generators are demanded when they run and read a provider.
          return { initHooks: discoverInitHooks(startup.graph.modules) };
        },
        catch: (error) => error,
      });

      const resolved = yield* resolveModuleOptionsEffect(startup.graph, startup.rootConfiguration, {
        ensure: (token, use) =>
          Effect.flatMap(
            acquisition.ensure(token, {
              owner: use.owner,
              requester: `${use.owner.name} configuration for ${use.module.name}`,
            }),
            (value) =>
              Effect.as(
                acquisition.assertStartupRead(
                  `${use.owner.name} configuration for ${use.module.name}`,
                  token,
                ),
                value,
              ),
          ),
        managed: acquisition.managed,
        projectContext: (owners, context) => session.projectContext(owners, context),
        publish: (configuration, pending) => session.previewConfiguration(configuration, pending),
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
        // The host-facing view; module contexts receive only the projection of it.
        applicationConfig: Context.get(config.context(), ApplicationConfig),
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
                      winner?.provider !== acquired.provider ||
                      !sameOwners(winner?.owners, acquired.owners)
                    ) {
                      throw new Error(
                        `Cannot replace acquired bootstrap provider: ${tokenName(token)}`,
                      );
                    }
                  }
                  return { ...staged, plans };
                },
                catch: (error) => error,
              });
              const bootstrapConfig = startup.applicationConfig
                ? { applicationConfig: startup.applicationConfig }
                : {};
              const finalDefinition: ModuleDefinition = {
                graph: next.graph,
                providers: next.plans,
                configuration,
                readonlyTokens: startup.readonlyTokens,
                loggerInstalls: next.loggerInstalls,
                ...(settings !== base
                  ? { applicationConfig: Context.get(config.context(), ApplicationConfig) }
                  : bootstrapConfig),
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
