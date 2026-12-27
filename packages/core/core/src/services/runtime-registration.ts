import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import type { ModuleClass, Provider, ProviderPlan, Token } from "../types/core.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { planProviders } from "../providers/plan-providers.js";
import { providerLifetime } from "../providers/provider-lifetime.js";
import { ScopedProvider } from "../providers/scoped-provider.js";
import { tokenName } from "../providers/token-name.js";
import { validateLayerBinding } from "../providers/validate-layer-binding.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { providerLayer } from "./effect-provider-layer.js";
import { runtimeResolution } from "./runtime-resolution.js";
import { runtimeState, type ContainerScopes, type RuntimeState } from "./runtime-state.js";

const { indexManagedKeys, managedToken, projectContext, readDependency, resolveProvider } =
  runtimeResolution;
const { memoizable, nativeBindings, serviceToken, trackCommitted } = runtimeState;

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
  scopes: ContainerScopes,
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
  scopes: ContainerScopes,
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

function attachContainers(state: RuntimeState, scopes: ContainerScopes) {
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

/** Dynamic provider registration and DI-container attachment over one runtime state. */
export const runtimeRegistration = {
  registerProvider,
  attachContainers,
} as const;
