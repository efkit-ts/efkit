import { Context, Deferred, Effect, Exit, Layer, Scope } from "effect";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { planProviders } from "../providers/plan-providers.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { providerLayer } from "./effect-provider-layer.js";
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

interface RuntimeBinding extends OwnedProvider {
  readonly value: unknown;
}

interface RuntimeState {
  context: Context.Context<never>;
  readonly graph: ModuleGraph;
  readonly scope: Scope.Closeable;
  readonly keys: Map<Token, Context.Key<never, unknown>>;
  readonly providers: OwnedProvider[];
  readonly bindings: Map<Token, RuntimeBinding>;
  readonly pending: Map<Token, Deferred.Deferred<void>>;
  closed: boolean;
  nextKey: number;
}

type ProviderOwners = ModuleClass | ReadonlySet<ModuleClass>;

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
        if (owners === graph.root) return base;
      } else if (owners.size === 1 && owners.has(graph.root)) return base;
      const key = scopeKey(owners, indices);
      const previous = containers.get(key);
      if (previous) return previous.container;
      const container = new EffectDIContainer();
      const scopedOwners = typeof owners === "function" ? new Set([owners]) : owners;
      containers.set(key, { container, owners: scopedOwners });
      bind?.(container, scopedOwners);
      return container;
    },
    attach(base: EffectDIContainer, attach: NonNullable<typeof bind>) {
      bind = attach;
      bind(base, new Set([graph.root]));
      for (const entry of containers.values()) bind(entry.container, entry.owners);
    },
  };
}

function tokenName(token: Token): string {
  return typeof token === "symbol" ? token.toString() : token.name;
}

function resolveProvider<T>(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  token: Token<T>,
  owners?: ProviderOwners,
): T {
  if (state.closed) throw new Error("Module runtime is closed");
  const binding = state.bindings.get(token);
  if (!binding) throw new Error(`Missing provider: ${tokenName(token)}`);
  if (typeof owners === "function") {
    if (!canAccessProvider(owners, token, binding?.owners, state.graph))
      throw new Error(`${owners.name} cannot access provider: ${tokenName(token)}`);
  } else if (owners) {
    for (const owner of owners) {
      if (!canAccessProvider(owner, token, binding?.owners, state.graph))
        throw new Error(`${owner.name} cannot access provider: ${tokenName(token)}`);
    }
  }
  const value = binding.value;
  return (
    token === DIContainer && value instanceof EffectDIContainer && owners
      ? scopes.get(value, owners)
      : value
  ) as T;
}

function prepareRegistration(
  state: RuntimeState,
  provider: Provider,
  owners: ReadonlySet<ModuleClass>,
) {
  if (state.closed) throw new Error("Module runtime is closed");
  if (state.pending.has(provider.token))
    throw new Error(`Duplicate provider: ${tokenName(provider.token)}`);
  const plans = planProviders([...state.providers, { provider, owners }], state.graph);
  const plan = plans.find((item) => item.provider === provider);
  if (!plan) throw new Error("Missing dynamic provider plan");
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
  owners: ReadonlySet<ModuleClass>,
) {
  return Effect.uninterruptible(
    Effect.gen(function* () {
      const child = yield* Scope.fork(state.scope, "sequential");
      const added = yield* Layer.buildWithScope(
        providerLayer(plan, key, state.keys, scopes.get),
        child,
      ).pipe(
        Effect.provideContext(state.context),
        Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(child, exit) : Effect.void)),
      );
      if (state.closed) {
        yield* Scope.close(child, Exit.void);
        return yield* Effect.fail(new Error("Module runtime is closed"));
      }
      const value = Context.get(added, key);
      state.context = Context.add(state.context, key, value);
      state.keys.set(plan.provider.token, key);
      const binding = { provider: plan.provider, owners, value };
      state.providers.push(binding);
      state.bindings.set(plan.provider.token, binding);
    }),
  );
}

function registerProvider(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
  provider: Provider,
  owners: ReadonlySet<ModuleClass>,
) {
  return Effect.acquireUseRelease(
    Effect.try({
      try: () => prepareRegistration(state, provider, owners),
      catch: (error) => error,
    }),
    ({ plan, key }) => acquireRegistration(state, scopes, plan, key, owners),
    ({ done }) =>
      Effect.sync(() => {
        state.pending.delete(provider.token);
        Deferred.doneUnsafe(done, Effect.void);
      }),
  );
}

function runtimeServices(
  state: RuntimeState,
  scopes: ReturnType<typeof containerScopes>,
): RuntimeServices {
  let closing: Promise<void> | undefined;
  return {
    get: <T>(token: Token<T>): T => resolveProvider(state, scopes, token),
    getFor: <T>(owner: ModuleClass, token: Token<T>): T =>
      resolveProvider(state, scopes, token, owner),
    close() {
      if (!closing) {
        state.closed = true;
        const active = [...state.pending.values()];
        closing = Effect.runPromise(
          Effect.gen(function* () {
            for (const done of active) yield* Deferred.await(done);
            yield* Scope.close(state.scope, Exit.void);
          }),
        );
      }
      return closing;
    },
  };
}

function attachContainers(state: RuntimeState, scopes: ReturnType<typeof containerScopes>) {
  const key = state.keys.get(DIContainer);
  const container = key ? Context.get(state.context, key) : undefined;
  if (!(container instanceof EffectDIContainer)) return;
  scopes.attach(container, (container, owners) =>
    container.attach({
      resolve: (token) =>
        Effect.try({
          try: () => resolveProvider(state, scopes, token, owners),
          catch: (error) => error,
        }),
      register: (provider) => registerProvider(state, scopes, provider, owners),
    }),
  );
}

export function createRuntimeSession(
  definition: ModuleDefinition,
  scope: Scope.Closeable,
  keys: Map<Token, Context.Key<never, unknown>>,
) {
  const scopes = containerScopes(definition.graph);
  return {
    scopedContainer: scopes.get,
    attach(context: Context.Context<never>) {
      const providers: OwnedProvider[] = [];
      const bindings = new Map<Token, RuntimeBinding>();
      for (const { provider, owners } of definition.providers) {
        const key = keys.get(provider.token);
        if (!key) throw new Error("Missing provider key");
        const binding = {
          provider,
          ...(owners ? { owners } : {}),
          value: Context.get(context, key),
        };
        providers.push(binding);
        bindings.set(provider.token, binding);
      }
      const state: RuntimeState = {
        context,
        graph: definition.graph,
        scope,
        keys,
        providers,
        bindings,
        pending: new Map(),
        closed: false,
        nextKey: keys.size,
      };
      attachContainers(state, scopes);
      return runtimeServices(state, scopes);
    },
  };
}
