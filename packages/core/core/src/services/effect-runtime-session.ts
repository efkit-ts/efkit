import type * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Context from "effect/Context";
import type { OwnedProvider } from "../composition/compose.js";
import type { ApplicationSettings } from "../types/configuration.js";
import type {
  ModuleClass,
  ModuleDefinition,
  ModuleGraph,
  ProviderPlan,
  Token,
} from "../types/core.js";
import { ModuleEffectContext } from "../contracts/abstracts/module-effect-context.js";
import { layerContext } from "../providers/layer-context.js";
import { tokenName } from "../providers/token-name.js";
import { validateLayerBinding } from "../providers/validate-layer-binding.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { EffectModuleEffectContext } from "./effect-module-effect-context.js";
import { EffectOperationScope } from "./effect-operation-scope.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";
import { runtimeRegistration } from "./runtime-registration.js";
import { runtimeResolution } from "./runtime-resolution.js";
import { createRuntimeServices } from "./runtime-services.js";
import { runtimeState, type RuntimeBinding, type RuntimeState } from "./runtime-state.js";

const { containerScopes, moduleSettings, nativeBindings, runtimeViews, trackCommitted } =
  runtimeState;
const {
  contextForOwners,
  projectContext,
  projectionFor,
  projectForOwner,
  resolveProvider,
  scopedDependency,
} = runtimeResolution;
const { attachContainers } = runtimeRegistration;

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
  const services = createRuntimeServices(state, scopes);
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
      return scopedDependency(state, scopes, token, value, owners);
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
