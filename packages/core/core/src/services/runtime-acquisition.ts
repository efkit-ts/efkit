import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Scope from "effect/Scope";
import type { ModuleDefinition, ModuleClass, ProviderPlan, Token } from "../types/core.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { createScopedProvider } from "../providers/scoped-resolution.js";
import { tokenName } from "../providers/token-name.js";
import { runFactory } from "../runtime/run-factory.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { ConfigService } from "./config-service.js";
import { CurrentLifecycle } from "./current-lifecycle.js";
import { providerLayer } from "./effect-provider-layer.js";
import { createRuntimeSession } from "./effect-runtime-session.js";
import { LoggingService } from "./logging-service.js";
import { runtimeConsumer, type AcquireDemand, type AcquireResolve } from "./runtime-consumer.js";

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
  });
}

/** Demands the plans a pre-init factory reads, as a declared dependency of its consumer. */
const { assertFactoryLifetime, ownersOf } = runtimeConsumer;

export function createAcquisition(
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
  /** Configuration and logger generators run before startup, so they read singletons only. */
  const assertStartupRead = (requester: string, token: Token): Effect.Effect<void, unknown> => {
    const target = planned.get(token);
    return target && target.lifetime !== "singleton"
      ? Effect.fail(
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          new Error(
            `${requester} cannot use ${target.lifetime} provider ${tokenName(token)} before startup; configuration and logger factories read singletons only`,
          ),
        )
      : Effect.void;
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
    if (plan.lifetime !== "singleton") {
      session.commit(
        plan,
        createScopedProvider(plan, session.readDependency, memo, managed, (owners, context) =>
          session.projectContext(owners, context),
        ),
      );
      committed.set(plan.provider.token, plan);
      return Effect.void;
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
            // A scoped binding must go through `resolve`, which checks the consumer's lifetime.
            committed.has(read) && planned.get(read)?.lifetime === "singleton"
              ? { value: session.readDependency(read, plan.owners) }
              : undefined,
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
              ? Effect.flatMap(Scope.close(child as Scope.Closeable, exit), () =>
                  Effect.sync(() => {
                    const index = acquiring.lastIndexOf(token);
                    if (index !== -1) {
                      acquiring.splice(index, 1);
                    }
                  }),
                )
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
          assertFactoryLifetime(target, consumer);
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
      yield* prepareNativeLayers(definition, plans, session, acquire);
      for (const declaration of definition.loggerInstalls ?? []) {
        const owners = new Set([declaration.owner]);
        const environment = Context.makeUnsafe<unknown>(
          new Map(Context.merge(provided, session.contextFor(owners)).mapUnsafe),
        );
        // The Layer installs its providers through LoggingService; its output is not shared.
        const layer = yield* runFactory(declaration.layer, {
          resolve: (token) =>
            Effect.flatMap(ensure(token, declaration.owner), (value) =>
              Effect.as(assertStartupRead("logger install", token), value),
            ),
          managed,
          subject: "logger install",
        }).pipe(Effect.updateContext((_context: Context.Context<never>) => environment));
        if (!Layer.isLayer(layer)) {
          // @effect-diagnostics-next-line globalErrorInEffectFailure:off
          return yield* Effect.fail(new TypeError("Logger factory must return a Layer"));
        }
        yield* Layer.buildWithMemoMap(layer, memo, scope).pipe(
          Effect.updateContext((_context: Context.Context<never>) => environment),
        );
      }
      for (const plan of definition.providers) {
        if (!committed.has(plan.provider.token)) {
          yield* acquire(plan);
        }
      }
      if (definition.providers.some((plan) => plan.lifetime === "request")) {
        session.operations.enable();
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
    assertStartupRead,
    onDemand(resolver: AcquireDemand | undefined) {
      demand = resolver;
    },
    finish,
    committed,
  };
}

/**
 * The settings a `@UseConfig` declaration derives from `base`, or `base` itself when the root
 * declares none. A throwaway acquisition reads the adapter before the host settings are fixed.
 */
