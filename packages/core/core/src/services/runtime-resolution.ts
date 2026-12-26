import * as Context from "effect/Context";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { OperationScope } from "../contracts/abstracts/operation-scope.js";
import { assertLifetimeEdge } from "../providers/assert-lifetime-edge.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { layerContext } from "../providers/layer-context.js";
import { ScopedProvider } from "../providers/scoped-provider.js";
import { tokenName } from "../providers/token-name.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";
import {
  runtimeState,
  type ContainerScopes,
  type OwnerProjection,
  type ProviderOwners,
  type RuntimeState,
} from "./runtime-state.js";

const { nativeBindings, serviceToken, moduleOwner, operationsKey } = runtimeState;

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
  scopes: ContainerScopes,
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
  scopes: ContainerScopes,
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
  let value = binding.value;
  if (Context.isKey(token) && token.key === ApplicationConfig.key) {
    value = owners ? state.config.snapshot : state.settings;
  }
  return (owners ? scopedDependency(state, scopes, token, value, owners) : value) as T;
}

function configurationFor(state: RuntimeState, owners?: ProviderOwners): ConfigService {
  const owner = moduleOwner(owners, state.graph.root);
  // A provider with no single owning module has an ambiguous caller.
  if (!owner) {
    return state.config.forModule(undefined, "ambiguous");
  }
  const options =
    state.configPending && state.configUnresolved.has(owner)
      ? ConfigService.pending
      : (state.configOptions?.get(owner) ?? []);
  return state.config.forModule(options, state.moduleSettings.get(owner)!);
}

function scopedDependency(
  state: RuntimeState,
  scopes: ContainerScopes,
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
  for (const key of layerContext(layers, state.graph).mapUnsafe.keys()) {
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

/** Token resolution, access checks and owner-context projection over one runtime state. */
export const runtimeResolution = {
  accessibleTokens,
  assertProviderAccess,
  rejectSyncRead,
  readDependency,
  resolveProvider,
  configurationFor,
  scopedDependency,
  contextForOwners,
  indexManagedKeys,
  projectContext,
  projectionFor,
  projectForOwner,
  managedToken,
} as const;
