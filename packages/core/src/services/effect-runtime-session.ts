import { Context, Deferred, Effect, Exit, Layer, Scope } from "effect";
import type { OwnedProvider } from "../composition/compose.js";
import type {
  ModuleClass,
  ModuleDefinition,
  ModuleGraph,
  Provider,
  ProviderPlan,
  RuntimeServices,
  Token,
} from "../types/core.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { layerContext } from "../providers/layer-context.js";
import { planProviders } from "../providers/plan-providers.js";
import { tokenName } from "../providers/token-name.js";
import { validateLayerBinding } from "../providers/validate-layer-binding.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { providerLayer } from "./effect-provider-layer.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";

interface RuntimeBinding extends OwnedProvider {
  readonly value: unknown;
}

interface RuntimeState {
  context: Context.Context<never>;
  readonly graph: ModuleGraph;
  readonly scope: Scope.Closeable;
  readonly memo: Layer.MemoMap;
  readonly keys: Map<Token, Context.Key<never, unknown>>;
  readonly providers: OwnedProvider[];
  readonly bindings: Map<Token, RuntimeBinding>;
  /** Symbol and class tokens that resolve to `binding.value` without owners; aliases and Layer keys use `bindings`. */
  readonly committed: Map<Token, unknown>;
  readonly layerTokens: Set<Token>;
  readonly pending: Map<Token, Deferred.Deferred<void>>;
  readonly config: ConfigService;
  readonly logging: LoggingService;
  readonly modules: ModuleContext;
  readonly readonlyTokens: ReadonlySet<Token> | undefined;
  readonly overrides: Context.Context<never>;
  readonly configOptions: ReadonlyMap<ModuleClass, readonly unknown[]> | undefined;
  readonly globals: ReadonlySet<ModuleClass> | undefined;
  closed: boolean;
  nextKey: number;
  /** Caches derived from committed bindings; invalidated on every mutation. */
  readonly views: RuntimeViews;
}

type ProviderOwners = ModuleClass | ReadonlySet<ModuleClass>;

/**
 * Caches derived from committed bindings, rebuilt lazily after a mutation.
 * Committed bindings are immutable between dynamic registrations, so
 * permission and context derivations are safe to cache behind an explicit
 * invalidation on every registration and on close — permissions can never
 * serve stale results.
 */
interface RuntimeViews {
  /** Per-owner accessible-token sets; one Set.has replaces the grants/visible scan. */
  readonly access: Map<ModuleClass, Set<Token>>;
  /** Per-owner merged contexts, including only committed bindings. */
  readonly contexts: Map<ModuleClass, Context.Context<never>>;
  /** Per-container memoized resolve effects, cleared with the other caches. */
  readonly containers: Map<Token, Effect.Effect<unknown, unknown>>[];
  invalidate(): void;
}

function runtimeViews(): RuntimeViews {
  const access = new Map<ModuleClass, Set<Token>>();
  const contexts = new Map<ModuleClass, Context.Context<never>>();
  const containers: Map<Token, Effect.Effect<unknown, unknown>>[] = [];
  return {
    access,
    contexts,
    containers,
    invalidate() {
      access.clear();
      contexts.clear();
      for (const resolved of containers) {
        resolved.clear();
      }
    },
  };
}

/**
 * A token is memoizable when resolution is a committed value shared by every
 * resolve for one owners view. The container, configuration and module-context
 * views are built per resolve, so they always re-evaluate.
 */
function memoizable(token: Token): boolean {
  return (
    token !== DIContainer &&
    token !== ConfigService &&
    token !== ConfigService.key &&
    token !== ModuleContext &&
    token !== ModuleContext.key
  );
}

function* nativeBindings(
  bindings: ReadonlyMap<Token, RuntimeBinding>,
  tokens: ReadonlySet<Token>,
): Iterable<RuntimeBinding> {
  for (const token of tokens) {
    const binding = bindings.get(token);
    if (binding) {
      yield binding;
    }
  }
}

function serviceToken(token: Token): Token {
  if (token === ConfigService.key) {
    return ConfigService;
  }
  if (token === LoggingService.key) {
    return LoggingService;
  }
  if (token === ModuleContext.key) {
    return ModuleContext;
  }
  return token;
}

function trackCommitted(committed: Map<Token, unknown>, token: Token, value: unknown): void {
  if (token === serviceToken(token) && !Context.isKey(token)) {
    committed.set(token, value);
  }
}

function moduleOwner(
  owners: ProviderOwners | undefined,
  root?: ModuleClass,
): ModuleClass | undefined {
  if (typeof owners === "function") {
    return owners;
  }
  if (owners === undefined) {
    return root;
  }
  if (owners.size === 1) {
    return owners.values().next().value;
  }
  return undefined;
}

function scopeKey(owners: ProviderOwners, indices: ReadonlyMap<ModuleClass, number>): string {
  if (typeof owners === "function") {
    const index = indices.get(owners);
    return index === undefined ? "" : String(index);
  }
  return [...owners]
    .flatMap((owner) => {
      const index = indices.get(owner);
      return index === undefined ? [] : [index];
    })
    .sort((left, right) => left - right)
    .join(",");
}

function containerScopes(graph: ModuleGraph) {
  const containers = new Map<
    string,
    { container: EffectDIContainer; owners: ReadonlySet<ModuleClass> }
  >();
  const indices = new Map(graph.modules.map((module, index) => [module, index]));
  let bind: ((container: EffectDIContainer, owners: ReadonlySet<ModuleClass>) => void) | undefined;
  return {
    get(base: EffectDIContainer, owners: ProviderOwners) {
      if (typeof owners === "function") {
        if (owners === graph.root) {
          return base;
        }
      } else if (owners.size === 1 && owners.has(graph.root)) {
        return base;
      }
      const key = scopeKey(owners, indices);
      const previous = containers.get(key);
      if (previous) {
        return previous.container;
      }
      const container = new EffectDIContainer();
      const scopedOwners = typeof owners === "function" ? new Set([owners]) : owners;
      containers.set(key, { container, owners: scopedOwners });
      bind?.(container, scopedOwners);
      return container;
    },
    attach(base: EffectDIContainer, attach: NonNullable<typeof bind>) {
      bind = attach;
      bind(base, new Set([graph.root]));
      for (const entry of containers.values()) {
        bind(entry.container, entry.owners);
      }
    },
  };
}

/** Per-owner accessible-token set, built once from committed bindings. */
function accessibleTokens(state: RuntimeState, owner: ModuleClass): Set<Token> {
  const cached = state.views.access.get(owner);
  if (cached) {
    return cached;
  }
  const accessible = new Set<Token>();
  for (const [token, binding] of state.bindings) {
    if (canAccessProvider(owner, token, binding.owners, state.graph)) {
      accessible.add(token);
    }
  }
  state.views.access.set(owner, accessible);
  return accessible;
}

function assertProviderAccess(state: RuntimeState, token: Token, owners?: ProviderOwners): void {
  if (!owners) {
    return;
  }
  const forbid = (owner: ModuleClass): void => {
    throw new Error(`${owner.name} cannot access provider: ${tokenName(token)}`);
  };
  // The access index stores binding keys (serviceToken-canonical); built-in
  // aliases like ConfigService.key must hit the same entry as the class token.
  const canonical = serviceToken(token);
  if (typeof owners === "function") {
    if (!accessibleTokens(state, owners).has(canonical)) {
      forbid(owners);
    }
  } else {
    for (const owner of owners) {
      if (!accessibleTokens(state, owner).has(canonical)) {
        forbid(owner);
      }
    }
  }
}

function resolveProvider<T>(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  token: Token<T>,
  owners?: ProviderOwners,
): T {
  if (state.closed) {
    throw new Error("Module runtime is closed");
  }
  // Fast path for ownerless lookups of committed symbol/class bindings. Values
  // are never `undefined`, so a miss falls through to the general path, which
  // also resolves alias keys and native Layer services.
  if (owners === undefined) {
    const value = state.committed.get(token);
    if (value !== undefined) {
      return value as T;
    }
  }
  const binding = state.bindings.get(serviceToken(token));
  if (!binding) {
    const visible = layerContext(
      nativeBindings(state.bindings, state.layerTokens),
      state.graph,
      typeof owners === "function" ? new Set([owners]) : owners,
    );
    if (Context.isKey(token) && visible.mapUnsafe.has(token.key)) {
      return Context.getUnsafe(visible, token);
    }
    throw new Error(`Missing provider: ${tokenName(token)}`);
  }
  assertProviderAccess(state, token, owners);
  const value =
    Context.isKey(token) && token.key === ApplicationConfig.key
      ? state.config.snapshot
      : binding.value;
  return (owners ? scopedDependency(state, scopes, token, value, owners) : value) as T;
}

function configurationFor(state: RuntimeState, owners?: ProviderOwners): ConfigService {
  const owner = moduleOwner(owners, state.graph.root);
  return state.config.forModule(
    owner ? (state.configOptions?.get(owner) ?? []) : undefined,
    owner ? state.globals?.has(owner) : false,
  );
}

function scopedDependency(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  token: Token,
  value: unknown,
  owners: ProviderOwners,
): unknown {
  if (token === DIContainer && value instanceof EffectDIContainer) {
    return scopes.get(value, owners);
  }
  if (token === ConfigService || token === ConfigService.key) {
    return configurationFor(state, owners);
  }
  if (token === ModuleContext || token === ModuleContext.key) {
    return state.modules.forModule(moduleOwner(owners));
  }
  return value;
}

function prepareRegistration(
  state: RuntimeState,
  provider: Provider,
  owners: ReadonlySet<ModuleClass>,
) {
  if (state.closed) {
    throw new Error("Module runtime is closed");
  }
  if (state.pending.has(provider.token)) {
    throw new Error(`Duplicate provider: ${tokenName(provider.token)}`);
  }
  if (isReadonlyToken(provider.token, state.readonlyTokens)) {
    throw new TypeError(`Application service is read-only: ${tokenName(provider.token)}`);
  }
  const previous = state.bindings.get(provider.token);
  if (previous && provider.replace) {
    for (const owner of owners) {
      if (!canAccessProvider(owner, provider.token, previous.owners, state.graph)) {
        throw new Error(`${owner.name} cannot replace provider: ${tokenName(provider.token)}`);
      }
    }
  }
  const effectiveOwners = previous && provider.replace ? previous.owners : owners;
  const plans = planProviders(
    [
      ...state.providers.filter(
        (entry) => !provider.replace || entry.provider.token !== provider.token,
      ),
      { provider, ...(effectiveOwners ? { owners: effectiveOwners } : {}) },
    ],
    state.graph,
  );
  const plan = plans.find((item) => item.provider === provider);
  if (!plan) {
    throw new Error("Missing dynamic provider plan");
  }
  const key = Context.Service<never, unknown>(`effex/provider/${state.nextKey++}`);
  const done = Deferred.makeUnsafe<void>();
  state.pending.set(provider.token, done);
  return { plan, key, done };
}

function acquireRegistration(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  plan: ProviderPlan,
  key: Context.Key<never, unknown>,
) {
  return Effect.uninterruptible(
    Effect.gen(function* () {
      const child = yield* Scope.fork(state.scope, "sequential");
      const added = yield* Layer.buildWithMemoMap(
        providerLayer(
          plan,
          key,
          state.keys,
          (token, value, owners) => scopedDependency(state, scopes, token, value, owners),
          state.memo,
        ),
        state.memo,
        child,
      ).pipe(
        Effect.provideContext(
          Context.merge(
            state.context,
            layerContext(
              nativeBindings(state.bindings, state.layerTokens),
              state.graph,
              plan.owners,
            ),
          ),
        ),
        Effect.tap((context) =>
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          Effect.try({
            try: () =>
              validateLayerBinding(
                { provider: plan.provider, value: Context.get(context, key) },
                nativeBindings(state.bindings, state.layerTokens),
                state.readonlyTokens,
              ),
            catch: (error) => error,
          }),
        ),
        Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(child, exit) : Effect.void)),
      );
      if (state.closed) {
        yield* Scope.close(child, Exit.void);
        // @effect-diagnostics-next-line globalErrorInEffectFailure:off
        return yield* Effect.fail(new Error("Module runtime is closed"));
      }
      const value = Context.get(added, key);
      state.context = Context.add(state.context, key, value);
      if (Context.isKey(plan.provider.token)) {
        state.context = Context.add(state.context, plan.provider.token, value);
      }
      state.keys.set(plan.provider.token, key);
      const binding = {
        provider: plan.provider,
        ...(plan.owners ? { owners: plan.owners } : {}),
        value,
      };
      const previous = state.providers.findIndex(
        (entry) => entry.provider.token === plan.provider.token,
      );
      if (previous === -1) {
        state.providers.push(binding);
      } else {
        state.providers.splice(previous, 1, binding);
      }
      state.bindings.set(plan.provider.token, binding);
      trackCommitted(state.committed, plan.provider.token, binding.value);
      if (plan.provider.useLayer) {
        state.layerTokens.add(plan.provider.token);
      } else {
        state.layerTokens.delete(plan.provider.token);
      }
      // Committed bindings changed: every derived cache may now be stale.
      state.views.invalidate();
    }),
  );
}

function registerProvider(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  provider: Provider,
  owners: ReadonlySet<ModuleClass>,
) {
  const token = serviceToken(provider.token);
  const registration =
    token === provider.token || provider.useLayer ? provider : { ...provider, token };
  return Effect.acquireUseRelease(
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    Effect.try({
      try: () => prepareRegistration(state, registration, owners),
      catch: (error) => error,
    }),
    ({ plan, key }) => acquireRegistration(state, scopes, plan, key),
    ({ done }) =>
      Effect.sync(() => {
        state.pending.delete(registration.token);
        Deferred.doneUnsafe(done, Effect.void);
      }),
  );
}

function runtimeServices(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
): RuntimeServices {
  let closing: Promise<void> | undefined;
  let closeEffect: Effect.Effect<void, unknown> | undefined;
  const close = () =>
    Effect.suspend(() => {
      if (!closeEffect) {
        state.closed = true;
        state.views.invalidate();
        const active = [...state.pending.values()];
        const done = Deferred.makeUnsafe<void, unknown>();
        closeEffect = Deferred.await(done);
        return Effect.uninterruptible(
          Effect.gen(function* () {
            const exit = yield* Effect.exit(
              Effect.gen(function* () {
                for (const pending of active) {
                  yield* Deferred.await(pending);
                }
                yield* Scope.close(state.scope, Exit.void);
              }),
            );
            yield* Deferred.done(done, exit);
            return yield* exit;
          }),
        );
      }
      return closeEffect;
    });
  return {
    get: <T>(token: Token<T>): T => resolveProvider(state, scopes, token),
    getFor: <T>(owner: ModuleClass, token: Token<T>): T =>
      resolveProvider(state, scopes, token, owner),
    close() {
      closing ??= Effect.runPromise(close());
      return closing;
    },
    closeEffect: close,
    contextFor(owner) {
      const cached = state.views.contexts.get(owner);
      if (cached) {
        return cached;
      }
      let context = Context.add(
        Context.merge(
          Context.merge(
            state.overrides,
            layerContext(
              nativeBindings(state.bindings, state.layerTokens),
              state.graph,
              new Set([owner]),
            ),
          ),
          configurationFor(state, owner).context(),
        ),
        ApplicationConfig,
        state.config.snapshot,
      );
      context = Context.merge(
        context,
        Context.merge(state.modules.forModule(owner).context(), state.logging.context()),
      );
      for (const [token, binding] of state.bindings) {
        if (
          Context.isKey(token) &&
          !isReadonlyToken(token, state.readonlyTokens) &&
          accessibleTokens(state, owner).has(token)
        ) {
          context = Context.add(context, token, binding.value);
        }
      }
      state.views.contexts.set(owner, context);
      return context;
    },
  };
}

function attachContainers(state: RuntimeState, scopes: ReturnType<typeof containerScopes>) {
  const key = state.keys.get(DIContainer);
  const container = key ? Context.get(state.context, key) : undefined;
  if (!(container instanceof EffectDIContainer)) {
    return;
  }
  scopes.attach(container, (container, owners) => {
    // Memoized success effects per token: committed binding values are
    // immutable between registrations, so one success Effect can serve every
    // resolve for this owners view. Each registration and close clears the
    // cache, so permissions and re-registered values are never served stale.
    const resolved = new Map<Token, Effect.Effect<unknown, unknown>>();
    state.views.containers.push(resolved);
    container.attach({
      resolve: <T>(token: Token<T>): Effect.Effect<T, unknown> => {
        const cached = resolved.get(token);
        if (cached !== undefined) {
          return cached as Effect.Effect<T, unknown>;
        }
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        return Effect.try({
          try: () => {
            const value = resolveProvider(state, scopes, token, owners);
            if (memoizable(token)) {
              resolved.set(token, Effect.succeed(value));
            }
            return value;
          },
          catch: (error) => error,
        }) as Effect.Effect<T, unknown>;
      },
      register: (provider) => registerProvider(state, scopes, provider, owners),
    });
  });
}

export function createRuntimeSession(
  definition: ModuleDefinition,
  scope: Scope.Closeable,
  keys: Map<Token, Context.Key<never, unknown>>,
  initialConfig: ConfigService,
  logging: LoggingService,
  memo: Layer.MemoMap,
) {
  const config = initialConfig;
  const modules = new ModuleContext(definition.graph, definition.graph.root);
  const scopes = containerScopes(definition.graph);
  const providers: OwnedProvider[] = [];
  const bindings = new Map<Token, RuntimeBinding>();
  const committed = new Map<Token, unknown>();
  const layerTokens = new Set<Token>();
  return {
    commit(plan: ProviderPlan, value: unknown) {
      const binding: RuntimeBinding = {
        provider: plan.provider,
        ...(plan.owners ? { owners: plan.owners } : {}),
        value,
      };
      validateLayerBinding(
        binding,
        nativeBindings(bindings, layerTokens),
        definition.readonlyTokens,
      );
      providers.push(binding);
      bindings.set(plan.provider.token, binding);
      trackCommitted(committed, plan.provider.token, value);
      if (plan.provider.useLayer) {
        layerTokens.add(plan.provider.token);
      }
    },
    layerValue(token: Token, owners?: ReadonlySet<ModuleClass>): unknown {
      const context = layerContext(nativeBindings(bindings, layerTokens), definition.graph, owners);
      if (!Context.isKey(token) || !context.mapUnsafe.has(token.key)) {
        throw new Error(`Missing Layer service: ${tokenName(token)}`);
      }
      return Context.getUnsafe(context, token);
    },
    scopedDependency(this: void, token: Token, value: unknown, owners: ReadonlySet<ModuleClass>) {
      if (token === DIContainer && value instanceof EffectDIContainer) {
        return scopes.get(value, owners);
      }
      if (token === ConfigService || token === ConfigService.key) {
        const owner = moduleOwner(owners);
        return config.forModule(
          owner ? (definition.configuration?.get(owner) ?? []) : undefined,
          owner ? definition.globals?.has(owner) : false,
        );
      }
      if (token === ModuleContext || token === ModuleContext.key) {
        return modules.forModule(moduleOwner(owners));
      }
      return value;
    },
    contextFor(owners?: ReadonlySet<ModuleClass>) {
      const owner = moduleOwner(owners, definition.graph.root);
      return Context.merge(
        layerContext(nativeBindings(bindings, layerTokens), definition.graph, owners),
        Context.merge(
          Context.add(
            config
              .forModule(
                owner ? (definition.configuration?.get(owner) ?? []) : undefined,
                owner ? definition.globals?.has(owner) : false,
              )
              .context(),
            ApplicationConfig,
            config.snapshot,
          ),
          Context.merge(modules.forModule(owner).context(), logging.context()),
        ),
      );
    },
    attach(context: Context.Context<never>, overrides: Context.Context<never>) {
      const state: RuntimeState = {
        context,
        views: runtimeViews(),
        graph: definition.graph,
        scope,
        memo,
        keys,
        providers,
        bindings,
        committed,
        layerTokens,
        pending: new Map(),
        config,
        logging,
        modules,
        readonlyTokens: definition.readonlyTokens,
        overrides,
        configOptions: definition.configuration,
        globals: definition.globals,
        closed: false,
        nextKey: keys.size,
      };
      attachContainers(state, scopes);
      return runtimeServices(state, scopes);
    },
  };
}
