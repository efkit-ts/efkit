import { Context, Deferred, Effect, Exit, Layer, Scope } from "effect";
import type { OwnedProvider } from "../composition/compose.js";
import type { ApplicationSettings } from "../types/configuration.js";
import type {
  ModuleClass,
  ModuleDefinition,
  ModuleGraph,
  Provider,
  ProviderPlan,
  RuntimeServices,
  Token,
} from "../types/core.js";
import { moduleIdentity } from "../composition/module-identity.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { ModuleEffectContext } from "../contracts/abstracts/module-effect-context.js";
import { OperationScope } from "../contracts/abstracts/operation-scope.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { assertLifetimeEdge } from "../providers/assert-lifetime-edge.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { layerContext } from "../providers/layer-context.js";
import { planProviders } from "../providers/plan-providers.js";
import { providerLifetime } from "../providers/provider-lifetime.js";
import { ScopedProvider } from "../providers/scoped-provider.js";
import { tokenName } from "../providers/token-name.js";
import { validateLayerBinding } from "../providers/validate-layer-binding.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService, type ModuleSetting } from "./config-service.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { EffectModuleEffectContext } from "./effect-module-effect-context.js";
import { EffectOperationScope } from "./effect-operation-scope.js";
import { providerLayer } from "./effect-provider-layer.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";

interface RuntimeBinding extends OwnedProvider {
  readonly value: unknown;
}

interface RuntimeState {
  context: Context.Context<never>;
  graph: ModuleGraph;
  readonly scope: Scope.Closeable;
  readonly memo: Layer.MemoMap;
  readonly keys: Map<Token, Context.Key<never, unknown>>;
  readonly managedKeys: Set<string>;
  /** Bindings whose token is an Effect service key; the only ones an owner's Effect context needs. */
  readonly keyed: Map<Context.Key<unknown, unknown>, RuntimeBinding>;
  readonly providers: OwnedProvider[];
  readonly bindings: Map<Token, RuntimeBinding>;
  /** Symbol and class tokens that resolve to `binding.value` without owners; aliases and Layer keys use `bindings`. */
  readonly committed: Map<Token, unknown>;
  /** Tokens whose committed binding is a `ScopedProvider`. */
  readonly scoped: Set<Token>;
  readonly layerTokens: Set<Token>;
  readonly pending: Map<Token, Deferred.Deferred<void>>;
  readonly config: ConfigService;
  /** The complete settings; module-owned code reaches only what `config` projects for it. */
  readonly settings: ApplicationSettings;
  readonly moduleSettings: ReadonlyMap<ModuleClass, ModuleSetting>;
  readonly logging: LoggingService;
  /** The fixed `OperationScope` of this application. */
  readonly operations: EffectOperationScope;
  modules: ModuleContext;
  readonly readonlyTokens: ReadonlySet<Token> | undefined;
  configOptions: ReadonlyMap<ModuleClass, readonly unknown[]> | undefined;
  /** Modules with registrations still being resolved while bootstrap resolves configuration. */
  configUnresolved: ReadonlySet<ModuleClass>;
  closed: boolean;
  phase: "bootstrap" | "declaring" | "committing" | "open" | "closed";
  configPending: boolean;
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
  /** Per-owner handler-context projections; an entry is undefined when the owner sees no capability key. */
  readonly projections: Map<ModuleClass, OwnerProjection | undefined>;
  invalidate(): void;
}

/**
 * The capability keys a handler of one owner is given: the Effect-key services
 * it may read, and the ones it may not and that are removed from its context.
 * Built-in services and keys core does not manage pass through unchanged.
 */
interface OwnerProjection {
  readonly hidden: ReadonlySet<string>;
  readonly added: Context.Context<never> | undefined;
}

function runtimeViews(): RuntimeViews {
  const access = new Map<ModuleClass, Set<Token>>();
  const contexts = new Map<ModuleClass, Context.Context<never>>();
  const containers: Map<Token, Effect.Effect<unknown, unknown>>[] = [];
  const projections = new Map<ModuleClass, OwnerProjection | undefined>();
  return {
    access,
    contexts,
    containers,
    projections,
    invalidate() {
      access.clear();
      contexts.clear();
      projections.clear();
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

const operationsKey = serviceKeys.forClass(OperationScope);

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

/** Each module's own setting: the key its identity gives and the value the application supplied. */
function moduleSettings(
  settings: ApplicationSettings,
  graph: ModuleGraph,
): ReadonlyMap<ModuleClass, ModuleSetting> {
  const result = new Map<ModuleClass, ModuleSetting>();
  for (const module of graph.modules) {
    const identity = moduleIdentity(graph.metadata.get(coreMetadata.module, module));
    const key =
      identity === undefined
        ? undefined
        : identity.startsWith("@efkit/")
          ? identity.slice(7)
          : identity;
    result.set(module, {
      module,
      key,
      value:
        key !== undefined && Object.hasOwn(settings, key)
          ? (settings as Record<string, unknown>)[key]
          : undefined,
    });
  }
  return result;
}

/** Per-owner accessible-token set, built once from committed bindings. */
function accessibleTokens(state: RuntimeState, owner: ModuleClass): Set<Token> {
  const cached = state.views.access.get(owner);
  if (cached) {
    return cached;
  }
  const accessible = new Set<Token>();
  for (const [token, binding] of state.bindings) {
    if (canAccessProvider(owner, binding.owners, state.graph, binding.receivers)) {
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
  const binding = state.bindings.get(canonical);
  const allowed = (owner: ModuleClass): boolean =>
    state.phase === "open"
      ? accessibleTokens(state, owner).has(canonical)
      : binding !== undefined &&
        canAccessProvider(owner, binding.owners, state.graph, binding.receivers);
  if (typeof owners === "function") {
    if (!allowed(owners)) {
      forbid(owners);
    }
  } else {
    for (const owner of owners) {
      if (!allowed(owner)) {
        forbid(owner);
      }
    }
  }
}

/** A scoped binding is read with `yield*` or `DIContainer.resolve`, never synchronously. */
function rejectSyncRead(token: Token, value: ScopedProvider): never {
  throw new Error(
    `${tokenName(token)} has ${value.lifetime} lifetime; read it with yield* serviceKey(...) or DIContainer.resolve`,
  );
}

/** A dynamic provider is a singleton: it cannot capture a scoped binding. */
function readDependency<T>(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  token: Token<T>,
  consumer: ProviderPlan,
): T {
  const value = resolveProvider(state, scopes, token, consumer.owners);
  if (value instanceof ScopedProvider) {
    assertLifetimeEdge(consumer, token, value.lifetime);
  }
  return value;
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
    // The fixed operation scope is never a provider; the session owns one per application.
    if (token === OperationScope || token === operationsKey) {
      return state.operations as T;
    }
    if (state.phase !== "open") {
      const canonical = serviceToken(token);
      if (canonical === ConfigService) {
        return configurationFor(state, owners) as T;
      }
      if (canonical === ModuleContext) {
        return state.modules.forModule(moduleOwner(owners, state.graph.root)) as T;
      }
      if (canonical === LoggingService) {
        return state.logging as T;
      }
      if (Context.isKey(token) && token.key === ApplicationConfig.key) {
        // The host reads the complete settings; a module only their host part.
        return (owners ? state.config.snapshot : state.settings) as T;
      }
    }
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
      ? owners
        ? state.config.snapshot
        : state.settings
      : binding.value;
  return (owners ? scopedDependency(state, scopes, token, value, owners) : value) as T;
}

function configurationFor(state: RuntimeState, owners?: ProviderOwners): ConfigService {
  const owner = moduleOwner(owners, state.graph.root);
  // A provider with no single owning module has an ambiguous caller.
  return state.config.forModule(
    owner
      ? state.configPending && state.configUnresolved.has(owner)
        ? ConfigService.pending
        : (state.configOptions?.get(owner) ?? [])
      : undefined,
    owner ? state.moduleSettings.get(owner)! : "ambiguous",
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

function contextForOwners(state: RuntimeState, owners?: ReadonlySet<ModuleClass>) {
  const owner = moduleOwner(owners, state.graph.root);
  const cacheOwner = owners?.size === 1 ? owner : undefined;
  const cached =
    cacheOwner && state.phase === "open" ? state.views.contexts.get(cacheOwner) : undefined;
  if (cached) {
    return cached;
  }
  const config = configurationFor(state, owners).context();
  let context = Context.merge(
    layerContext(nativeBindings(state.bindings, state.layerTokens), state.graph, owners),
    Context.merge(
      // Only the host sees the complete settings; a module's context projects them.
      owners === undefined ? Context.add(config, ApplicationConfig, state.settings) : config,
      Context.merge(
        state.modules.forModule(owner).context(),
        Context.add(state.logging.context(), operationsKey, state.operations),
      ),
    ),
  );
  for (const [token, binding] of state.keyed) {
    if (
      !isReadonlyToken(token, state.readonlyTokens) &&
      (!owners ||
        [...owners].every((item) =>
          canAccessProvider(item, binding.owners, state.graph, binding.receivers),
        ))
    ) {
      context = Context.add(context, token, binding.value);
    }
  }
  if (cacheOwner && state.phase === "open") {
    state.views.contexts.set(cacheOwner, context);
  }
  return context;
}

function indexManagedKeys(state: RuntimeState): void {
  state.managedKeys.clear();
  for (const [token, key] of state.keys) {
    state.managedKeys.add(key.key);
    if (Context.isKey(token)) {
      state.managedKeys.add(token.key);
    }
  }
  for (const binding of nativeBindings(state.bindings, state.layerTokens)) {
    if (Context.isContext(binding.value)) {
      for (const key of binding.value.mapUnsafe.keys()) {
        state.managedKeys.add(key);
      }
    }
  }
}

function projectContext(
  state: RuntimeState,
  owners: ReadonlySet<ModuleClass> | undefined,
  incoming: Context.Context<never>,
) {
  const values = new Map<string, unknown>();
  for (const [key, value] of incoming.mapUnsafe) {
    if (!state.managedKeys.has(key)) {
      values.set(key, value);
    }
  }
  return Context.merge(Context.makeUnsafe<never>(values), contextForOwners(state, owners));
}

/** The capability keys an owner's handler context is projected from; undefined when it sees none. */
function projectionFor(state: RuntimeState, owner: ModuleClass): OwnerProjection | undefined {
  if (state.views.projections.has(owner)) {
    return state.views.projections.get(owner);
  }
  const values = new Map<string, unknown>();
  const hidden = new Set<string>();
  for (const [token, binding] of state.keyed) {
    // Read-only keys are built-in services; a scoped binding never enters an Effect context.
    if (isReadonlyToken(token, state.readonlyTokens) || binding.value instanceof ScopedProvider) {
      continue;
    }
    if (canAccessProvider(owner, binding.owners, state.graph, binding.receivers)) {
      values.set(token.key, binding.value);
    } else {
      hidden.add(token.key);
    }
  }
  const layers = nativeBindings(state.bindings, state.layerTokens);
  const visible = layerContext(layers, state.graph, new Set([owner])).mapUnsafe;
  for (const [key, value] of visible) {
    values.set(key, value);
  }
  // Every native service the owner cannot see is hidden, were a caller's context to carry it.
  for (const key of layerContext(layers, state.graph, undefined).mapUnsafe.keys()) {
    if (!visible.has(key) && !values.has(key)) {
      hidden.add(key);
    }
  }
  let projection: OwnerProjection | undefined;
  if (hidden.size !== 0 || values.size !== 0) {
    projection = { hidden, added: values.size ? Context.makeUnsafe<never>(values) : undefined };
  }
  // Only committed bindings may be cached: a later registration invalidates every view.
  if (state.phase === "open") {
    state.views.projections.set(owner, projection);
  }
  return projection;
}

/** `incoming` made safe and complete for a handler of `owner`; undefined when it needs no change. */
function projectForOwner(
  state: RuntimeState,
  owner: ModuleClass,
  incoming: Context.Context<never>,
): Context.Context<never> | undefined {
  const projection = projectionFor(state, owner);
  if (projection === undefined) {
    return undefined;
  }
  let kept: Map<string, unknown> | undefined;
  for (const key of projection.hidden) {
    if (incoming.mapUnsafe.has(key)) {
      kept ??= new Map(incoming.mapUnsafe); // copy only when something must go
      kept.delete(key);
    }
  }
  let adds = false;
  if (projection.added !== undefined) {
    for (const key of projection.added.mapUnsafe.keys()) {
      if (!incoming.mapUnsafe.has(key)) {
        adds = true;
        break;
      }
    }
  }
  if (kept === undefined && !adds) {
    return undefined; // nothing to remove, every readable key already present
  }
  const base = kept ? Context.makeUnsafe<never>(kept) : incoming;
  // Owner services first, incoming second: incoming values for readable keys win.
  return adds ? Context.merge(projection.added!, base) : base;
}

/** The committed token core manages under a `Context` key id, if any. */
function managedToken(state: RuntimeState, id: string): Token | undefined {
  return (
    serviceKeys.tokenOf(id) ??
    [...state.keys].find(
      ([token, key]) => key.key === id || (Context.isKey(token) && token.key === id),
    )?.[0]
  );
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
  if (providerLifetime(provider) !== "singleton") {
    throw new Error(`Dynamic provider ${tokenName(provider.token)} must be a singleton`);
  }
  const previous = state.bindings.get(provider.token);
  if (previous && provider.replace) {
    for (const owner of owners) {
      if (!canAccessProvider(owner, previous.owners, state.graph, previous.receivers)) {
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
  const key = Context.Service<never, unknown>(`efkit/provider/${state.nextKey++}`);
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
          (token, owners) => resolveProvider(state, scopes, token, owners),
          state.memo,
          {
            resolve: (token) =>
              // @effect-diagnostics-next-line unknownInEffectCatch:off
              Effect.try({
                try: () => readDependency(state, scopes, token, plan),
                catch: (error) => error,
              }),
            resolveNow: (token) => {
              try {
                return { value: readDependency(state, scopes, token, plan) };
              } catch {
                // Not committed: `resolve` reports the missing provider.
                return undefined;
              }
            },
            managed: (id) => managedToken(state, id),
          },
        ),
        state.memo,
        child,
      ).pipe(
        Effect.updateContext((context: Context.Context<never>) =>
          projectContext(state, plan.owners, Context.merge(state.context, context)),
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
        ...(plan.receivers ? { receivers: plan.receivers } : {}),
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
      if (Context.isKey(plan.provider.token)) {
        state.keyed.set(plan.provider.token, binding);
      }
      trackCommitted(state.committed, plan.provider.token, binding.value);
      if ("useLayer" in plan.provider) {
        state.layerTokens.add(plan.provider.token);
      } else {
        state.layerTokens.delete(plan.provider.token);
      }
      indexManagedKeys(state);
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
    token === provider.token || "useLayer" in provider ? provider : { ...provider, token };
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
        state.phase = "closed";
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
    get: <T>(token: Token<T>): T => {
      const value: unknown = resolveProvider(state, scopes, token);
      return state.scoped.size !== 0 && state.scoped.has(token)
        ? rejectSyncRead(token, value as ScopedProvider)
        : (value as T);
    },
    getFor: <T>(owner: ModuleClass, token: Token<T>): T => {
      const value: unknown = resolveProvider(state, scopes, token, owner);
      return state.scoped.size !== 0 && state.scoped.has(token)
        ? rejectSyncRead(token, value as ScopedProvider)
        : (value as T);
    },
    close() {
      closing ??= Effect.runPromise(close());
      return closing;
    },
    closeEffect: close,
    contextFor(owner) {
      const cached = state.phase === "open" ? state.views.contexts.get(owner) : undefined;
      if (cached) {
        return cached;
      }
      const context = contextForOwners(state, new Set([owner]));
      if (state.phase === "open") {
        state.views.contexts.set(owner, context);
      }
      return context;
    },
    projectContext(owner, context) {
      return projectContext(state, new Set([owner]), context);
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
        const read = Effect.try({
          try: () => resolveProvider(state, scopes, token, owners),
          catch: (error) => error,
        });
        return Effect.flatMap(read, (value) => {
          // A scoped binding resolves per read, so it is never memoized.
          if (value instanceof ScopedProvider) {
            return value.resolve as Effect.Effect<T, unknown>;
          }
          const effect = Effect.succeed(value as T);
          if (memoizable(token)) {
            resolved.set(token, effect);
          }
          return effect;
        });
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
  bootstrap = false,
) {
  const config = initialConfig;
  const settings: ApplicationSettings = Context.get(config.context(), ApplicationConfig);
  const modules = new ModuleContext(definition.graph, definition.graph.root);
  const scopes = containerScopes(definition.graph);
  const providers: OwnedProvider[] = [];
  const bindings = new Map<Token, RuntimeBinding>();
  const committed = new Map<Token, unknown>();
  const scoped = new Set<Token>();
  const layerTokens = new Set<Token>();
  const state: RuntimeState = {
    context: Context.empty(),
    views: runtimeViews(),
    graph: definition.graph,
    scope,
    memo,
    keys,
    managedKeys: new Set(),
    keyed: new Map(),
    providers,
    bindings,
    committed,
    scoped,
    layerTokens,
    pending: new Map(),
    config,
    settings,
    moduleSettings: moduleSettings(settings, definition.graph),
    logging,
    operations: new EffectOperationScope(),
    modules,
    readonlyTokens: definition.readonlyTokens,
    configOptions: definition.configuration,
    closed: false,
    phase: bootstrap ? "bootstrap" : "committing",
    configPending: bootstrap,
    configUnresolved: new Set(),
    nextKey: keys.size,
  };
  const services = runtimeServices(state, scopes);
  return {
    /** The fixed operation scope of this application. */
    get operations(): EffectOperationScope {
      return state.operations;
    },
    /** The graph committed bindings are checked against. */
    graph(): ModuleGraph {
      return state.graph;
    },
    indexKey(token: Token, key: Context.Key<never, unknown>) {
      state.managedKeys.add(key.key);
      if (Context.isKey(token)) {
        state.managedKeys.add(token.key);
      }
    },
    commit(plan: ProviderPlan, value: unknown) {
      const binding: RuntimeBinding = {
        provider: plan.provider,
        ...(plan.owners ? { owners: plan.owners } : {}),
        ...(plan.receivers ? { receivers: plan.receivers } : {}),
        value,
      };
      validateLayerBinding(binding, nativeBindings(bindings, layerTokens), state.readonlyTokens);
      providers.push(binding);
      bindings.set(plan.provider.token, binding);
      if (Context.isKey(plan.provider.token)) {
        state.keyed.set(plan.provider.token, binding);
      }
      trackCommitted(committed, plan.provider.token, value);
      scoped[plan.lifetime === "singleton" ? "delete" : "add"](plan.provider.token);
      if ("useLayer" in plan.provider) {
        layerTokens.add(plan.provider.token);
        if (Context.isContext(value)) {
          for (const key of value.mapUnsafe.keys()) {
            state.managedKeys.add(key);
          }
        }
      }
    },
    layerValue(token: Token, owners?: ReadonlySet<ModuleClass>): unknown {
      const context = layerContext(nativeBindings(bindings, layerTokens), state.graph, owners);
      if (!Context.isKey(token) || !context.mapUnsafe.has(token.key)) {
        throw new Error(`Missing Layer service: ${tokenName(token)}`);
      }
      return Context.getUnsafe(context, token);
    },
    readDependency(this: void, token: Token, owners?: ReadonlySet<ModuleClass>): unknown {
      return resolveProvider(state, scopes, token, owners);
    },
    scopedDependency(this: void, token: Token, value: unknown, owners: ReadonlySet<ModuleClass>) {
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
    },
    contextFor(owners?: ReadonlySet<ModuleClass>) {
      return contextForOwners(state, owners);
    },
    projectContext(owners: ReadonlySet<ModuleClass> | undefined, context: Context.Context<never>) {
      return projectContext(state, owners, context);
    },
    getFor<T>(owner: ModuleClass, token: Token<T>): T {
      return services.getFor(owner, token);
    },
    services,
    setConfiguration(
      graph: ModuleGraph,
      configuration: ReadonlyMap<ModuleClass, readonly unknown[]>,
    ) {
      state.graph = graph;
      state.modules = new ModuleContext(graph, graph.root);
      state.configOptions = configuration;
      state.configUnresolved = new Set();
      state.configPending = false;
      state.phase = "declaring";
      state.views.invalidate();
    },
    previewConfiguration(
      configuration: ReadonlyMap<ModuleClass, readonly unknown[]>,
      pending: ReadonlySet<ModuleClass>,
    ) {
      state.configOptions = configuration;
      state.configUnresolved = pending;
      state.views.invalidate();
    },
    committing(graph: ModuleGraph) {
      if (state.phase !== "declaring") {
        throw new Error("Module runtime declarations are not open");
      }
      state.phase = "committing";
      state.graph = graph;
      state.modules = new ModuleContext(graph, graph.root);
      state.views.invalidate();
    },
    attach(context: Context.Context<never>) {
      state.context = context;
      state.phase = "open";
      state.nextKey = keys.size;
      state.views.invalidate();
      attachContainers(state, scopes);
      const contextKey = state.keys.get(ModuleEffectContext);
      const effectContext = contextKey ? Context.get(state.context, contextKey) : undefined;
      if (effectContext instanceof EffectModuleEffectContext) {
        effectContext.attach(
          (owner, incoming) => projectForOwner(state, owner, incoming),
          (owner) => projectionFor(state, owner) !== undefined,
        );
      }
      return services;
    },
  };
}
