import { Context, Effect, References } from "effect";
import type {
  ModuleClass,
  ModuleComposer,
  ModuleDefinition,
  ModuleGraph,
  Provider,
  Token,
} from "../types/core.js";
import type { StartupDefinition } from "../types/staged-runtime.js";
import type { MetadataReader } from "./metadata-registry.js";
import { compose } from "../composition/compose.js";
import { createModuleGraph } from "../composition/module-graph.js";
import { snapshotModuleOptions } from "../composition/snapshot-module-options.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { ModuleEffectContext } from "../contracts/abstracts/module-effect-context.js";
import { OperationScope } from "../contracts/abstracts/operation-scope.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { BootstrapProviderPlanner } from "../providers/bootstrap-provider-planner.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { planProviders } from "../providers/plan-providers.js";
import { tokenName } from "../providers/token-name.js";
import { serviceKey } from "../runtime/service-key.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { EffectModuleEffectContext } from "./effect-module-effect-context.js";
import { LifecycleRunner } from "./lifecycle-runner.js";
import { LoggingService } from "./logging-service.js";
import { ModuleContext } from "./module-context.js";

/** Reads a key the acquisition context already holds, without yielding it to the factory driver. */
function ambient<I, T>(key: Context.Key<I, T>): Effect.Effect<T, never, I> {
  return Effect.map(Effect.context<I>(), (context) => Context.get(context, key));
}

export class DefaultModuleComposer implements ModuleComposer {
  constructor(private readonly lifecycle: LifecycleRunner) {}

  // `OperationScope` is a fixed service too: the runtime session owns its instance.
  #defaults(
    graph: ModuleGraph,
    defaultProviders: readonly Provider[],
    getGraph: () => ModuleGraph = () => graph,
  ): Map<Token, Provider> {
    const defaults: Provider[] = [
      { token: LifecycleRunner, use: this.lifecycle },
      {
        token: DIContainer,
        *use() {
          return new EffectDIContainer();
        },
      },
      // One projection per application: the runtime session attaches it when the application opens.
      {
        token: ModuleEffectContext,
        *use() {
          return new EffectModuleEffectContext();
        },
      },
      // Ambient keys have a provider with that key: reading it through the resolver would cycle.
      {
        token: ApplicationConfig,
        *use() {
          return yield* ambient(ApplicationConfig);
        },
      },
      {
        token: ConfigService,
        *use() {
          return yield* ambient(ConfigService.key);
        },
      },
      {
        token: ConfigService.key,
        *use() {
          return yield* serviceKey(ConfigService);
        },
      },
      {
        token: ModuleContext,
        *use() {
          return new ModuleContext(getGraph(), graph.root);
        },
      },
      {
        token: ModuleContext.key,
        *use() {
          return yield* serviceKey(ModuleContext);
        },
      },
      {
        token: LoggingService,
        *use() {
          return yield* ambient(LoggingService.key);
        },
      },
      {
        token: LoggingService.key,
        *use() {
          return yield* serviceKey(LoggingService);
        },
      },
      {
        token: References.CurrentLoggers,
        *use() {
          return yield* ambient(References.CurrentLoggers);
        },
      },
    ];
    const indexedDefaults = new Map(defaults.map((provider) => [provider.token, provider]));
    for (const provider of defaultProviders) {
      indexedDefaults.set(provider.token, provider);
    }
    return indexedDefaults;
  }

  prepare(
    root: ModuleClass,
    metadata: MetadataReader,
    rootConfiguration: readonly unknown[] = [],
    defaultProviders: readonly Provider[] = [],
    rootIsSnapshot = false,
  ): StartupDefinition {
    const { graph, earlyProviders } = createModuleGraph(root, metadata);
    let currentGraph = graph;
    const defaults = this.#defaults(graph, defaultProviders, () => currentGraph);
    const readonlyTokens = new Set<Token>([...defaults.keys(), OperationScope]);
    const explicit = new Map(earlyProviders.map((entry) => [entry.provider.token, entry]));
    for (const { provider } of earlyProviders) {
      if (isReadonlyToken(provider.token, readonlyTokens)) {
        throw new TypeError(`Application service is read-only: ${tokenName(provider.token)}`);
      }
    }
    const providers = [
      ...Array.from(defaults.values(), (provider) => ({ provider })),
      ...earlyProviders,
    ];
    const implicitProviders = new Set<(typeof providers)[number]>();
    for (const module of graph.modules) {
      const binding = explicit.get(module);
      if (binding) {
        if (!canAccessProvider(module, binding.owners, graph)) {
          throw new Error(`${module.name} cannot access provider: ${module.name}`);
        }
      } else {
        const implicit = {
          provider: { token: module, use: module },
          owners: new Set([module]),
        };
        providers.push(implicit);
        implicitProviders.add(implicit);
      }
    }
    const globals = new Set(
      graph.modules.filter(
        (module) => metadata.get(coreMetadata.module, module)?.visibility === "global",
      ),
    );
    const planner = new BootstrapProviderPlanner(providers, graph);
    return {
      graph,
      providers,
      implicitProviders,
      rootConfiguration: Object.freeze(
        rootIsSnapshot ? [...rootConfiguration] : rootConfiguration.map(snapshotModuleOptions),
      ),
      readonlyTokens,
      globals,
      hasProviderDeclarations: earlyProviders.length > 0,
      planner,
      setResolvedGraph(value) {
        currentGraph = value;
      },
    };
  }

  compose(
    root: ModuleClass,
    metadata: MetadataReader,
    rootConfiguration: readonly unknown[] = [],
    defaultProviders: readonly Provider[] = [],
  ): ModuleDefinition {
    const { graph, providers, ...configuration } = compose(root, metadata, rootConfiguration);
    const indexedDefaults = this.#defaults(graph, defaultProviders);
    const readonlyTokens = new Set<Token>([...indexedDefaults.keys(), OperationScope]);
    for (const { provider } of providers) {
      if (isReadonlyToken(provider.token, readonlyTokens)) {
        throw new TypeError(`Application service is read-only: ${tokenName(provider.token)}`);
      }
    }
    const plans = planProviders(
      [...Array.from(indexedDefaults.values(), (provider) => ({ provider })), ...providers],
      graph,
    );
    return { graph, providers: plans, readonlyTokens, ...configuration };
  }
}
