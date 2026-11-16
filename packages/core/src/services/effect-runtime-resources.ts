import { Context, Effect, Exit, Layer, Scope } from "effect";
import { providerLayer } from "./effect-provider-layer.js";
import { createRuntimeSession } from "./effect-runtime-session.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { ModuleContext } from "./module-context.js";
import { LoggingService } from "./logging-service.js";
import { CurrentLifecycle } from "./current-lifecycle.js";
import type {
  ModuleDefinition,
  ProviderPlan,
  RuntimeResources,
  RuntimeServices,
  Token,
} from "../types/core.js";

function buildProviders(
  definition: ModuleDefinition,
  keys: Map<Token, Context.Key<never, unknown>>,
  scope: Scope.Closeable,
  config: ConfigService,
  logging: LoggingService,
) {
  return Effect.gen(function* () {
    const session = createRuntimeSession(definition, scope, keys, config, logging);
    let provided: Context.Context<never> = Context.merge(
      yield* Effect.context<never>(),
      Context.merge(config.context(), logging.context()),
    );
    let overrides = Context.empty();
    const committed = new Set<Token>();
    const plans = new Map(definition.providers.map((plan) => [plan.provider.token, plan]));
    const acquire = (plan: ProviderPlan) =>
      Effect.gen(function* () {
        const key = keys.get(plan.provider.token);
        if (!key) return yield* Effect.die(new Error("Missing provider key"));
        const added = yield* Layer.buildWithScope(
          providerLayer(plan, key, keys, session.scopedDependency),
          scope,
        ).pipe(
          Effect.updateContext((_context: Context.Context<never>) =>
            Context.merge(provided, session.contextFor(plan.owners)),
          ),
        );
        const value = Context.get(added, key);
        provided = Context.add(provided, key, value);
        if (Context.isKey(plan.provider.token))
          provided = Context.add(provided, plan.provider.token, value);
        committed.add(plan.provider.token);
      });
    function required(token: Token, result: Set<Token>): void {
      if (result.has(token)) return;
      const plan = plans.get(token);
      if (!plan) throw new Error("Missing application layer dependency");
      for (const dependency of plan.dependencies) required(dependency, result);
      result.add(token);
    }
    for (const declaration of definition.applicationLayers ?? []) {
      const needed = new Set<Token>();
      for (const token of declaration.inject ?? []) required(token, needed);
      for (const plan of definition.providers)
        if (needed.has(plan.provider.token) && !committed.has(plan.provider.token))
          yield* acquire(plan);
      const dependencies = (declaration.inject ?? []).map((token) => {
        const key = keys.get(token);
        if (!key) throw new Error("Missing application layer dependency key");
        return session.scopedDependency(
          token,
          Context.get(provided, key),
          new Set([declaration.owner]),
        );
      });
      const layer = yield* Effect.try({
        try: () => Reflect.apply(declaration.useFactory, undefined, dependencies),
        catch: (error) => error,
      });
      if (!Layer.isLayer(layer))
        return yield* Effect.fail(new TypeError("Application layer factory must return a Layer"));
      const environment = Context.makeUnsafe<unknown>(
        new Map(
          Context.merge(provided, session.contextFor(new Set([declaration.owner]))).mapUnsafe,
        ),
      );
      const added = yield* Layer.buildWithScope(layer, scope).pipe(
        Effect.updateContext((_context: Context.Context<never>) => environment),
      );
      const installed = Context.omit(
        Scope.Scope,
        CurrentLifecycle,
        Layer.CurrentMemoMap,
        ApplicationConfig,
        ConfigService.key,
        ModuleContext.key,
        LoggingService.key,
      )(added);
      overrides = Context.merge(overrides, installed);
      provided = Context.merge(provided, installed);
    }
    for (const plan of definition.providers)
      if (!committed.has(plan.provider.token)) yield* acquire(plan);
    return session.attach(provided, overrides);
  });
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
      const keys = new Map<Token, Context.Key<never, unknown>>();
      for (const [index, plan] of definition.providers.entries())
        keys.set(plan.provider.token, Context.Service<never, unknown>(`effex/provider/${index}`));
      return Effect.gen(function* () {
        const inherited = yield* ApplicationConfig;
        const config = yield* ConfigService.make(
          definition.applicationConfig ?? inherited,
          definition.configuration?.get(definition.graph.root),
        );
        const environment = Context.merge(yield* Effect.context<never>(), config.context());
        const logging = new LoggingService(environment);
        return yield* buildProviders(definition, keys, scope, config, logging);
      }).pipe(
        Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(scope, exit) : Effect.void)),
      );
    });
  }
}
