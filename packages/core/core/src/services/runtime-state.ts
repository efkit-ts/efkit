import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Scope from "effect/Scope";
import type { OwnedProvider } from "../composition/compose.js";
import type { ApplicationSettings } from "../types/configuration.js";
import type { ModuleClass, ModuleGraph, Token } from "../types/core.js";
import { moduleIdentity } from "../composition/module-identity.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { OperationScope } from "../contracts/abstracts/operation-scope.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { ConfigService, type ModuleSetting } from "./config-service.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { EffectOperationScope } from "./effect-operation-scope.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";

export interface RuntimeBinding extends OwnedProvider {
  readonly value: unknown;
}

export interface RuntimeState {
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

export type ProviderOwners = ModuleClass | ReadonlySet<ModuleClass>;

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
export interface OwnerProjection {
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
    const key = identity?.startsWith("@efkit/") ? identity.slice(7) : identity;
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

/** Shared runtime-state types and derivation helpers. */
export const runtimeState = {
  runtimeViews,
  memoizable,
  nativeBindings,
  operationsKey,
  serviceToken,
  trackCommitted,
  moduleOwner,
  containerScopes,
  moduleSettings,
} as const;

export type ContainerScopes = ReturnType<typeof runtimeState.containerScopes>;
