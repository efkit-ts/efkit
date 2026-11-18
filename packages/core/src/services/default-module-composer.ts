import { LifecycleRunner } from "./lifecycle-runner.js";
import { compose } from "../composition/compose.js";
import { planProviders } from "../providers/plan-providers.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { tokenName } from "../providers/token-name.js";
import { ApplicationConfig } from "./application-config.js";
import { ConfigService } from "./config-service.js";
import { ModuleContext } from "./module-context.js";
import { LoggingService } from "./logging-service.js";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { EffectDIContainer } from "./effect-di-container.js";
import { MetadataRegistry } from "./metadata-registry.js";
import { References } from "effect";
import { isReadonlyToken } from "../providers/is-readonly-token.js";
import { canAccessLayerService } from "../providers/can-access-layer-service.js";
import type { MetadataReader } from "./metadata-registry.js";
import type {
  ModuleClass,
  ModuleComposer,
  ModuleDefinition,
  ModuleGraph,
  Provider,
  ProviderPlan,
  Token,
} from "../types/core.js";

function validateApplicationDependencies(
  declarations: readonly { readonly owner: ModuleClass; readonly inject?: readonly Token[] }[],
  plans: readonly ProviderPlan[],
  graph: ModuleGraph,
) {
  const indexed = new Map(plans.map((plan) => [plan.provider.token, plan]));
  for (const declaration of declarations) {
    for (const token of declaration.inject ?? []) {
      const dependency = indexed.get(token);
      if (!dependency) {
        if (canAccessLayerService(token, new Set([declaration.owner]), plans, graph)) {
          continue;
        }
        throw new Error(`Missing provider: ${tokenName(token)}`);
      }
      if (!canAccessProvider(declaration.owner, token, dependency.owners, graph)) {
        throw new Error(`${declaration.owner.name} cannot access provider: ${tokenName(token)}`);
      }
    }
  }
}

export class DefaultModuleComposer implements ModuleComposer {
  constructor(private readonly lifecycle: LifecycleRunner) {}

  compose(
    root: ModuleClass,
    metadata: MetadataReader,
    rootConfiguration: readonly unknown[] = [],
    defaultProviders: readonly Provider[] = [],
  ): ModuleDefinition {
    const { graph, providers, ...configuration } = compose(root, metadata, rootConfiguration);
    const defaults: Provider[] = [
      { token: LifecycleRunner, useValue: this.lifecycle },
      { token: DIContainer, useFactory: () => new EffectDIContainer() },
      { token: MetadataRegistry, useValue: new MetadataRegistry() },
      { token: ApplicationConfig, useEffect: () => ApplicationConfig },
      { token: ConfigService, useEffect: () => ConfigService.key },
      {
        token: ConfigService.key,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => config,
      },
      { token: ModuleContext, useFactory: () => new ModuleContext(graph, graph.root) },
      {
        token: ModuleContext.key,
        inject: [ModuleContext],
        useFactory: (context: ModuleContext) => context,
      },
      { token: LoggingService, useEffect: () => LoggingService.key },
      {
        token: LoggingService.key,
        inject: [LoggingService],
        useFactory: (logging: LoggingService) => logging,
      },
      { token: References.CurrentLoggers, useEffect: () => References.CurrentLoggers },
    ];
    const indexedDefaults = new Map(defaults.map((provider) => [provider.token, provider]));
    for (const provider of defaultProviders) {
      indexedDefaults.set(provider.token, provider);
    }
    const readonlyTokens = new Set(indexedDefaults.keys());
    for (const { provider } of providers) {
      if (isReadonlyToken(provider.token, readonlyTokens)) {
        throw new TypeError(`Application service is read-only: ${tokenName(provider.token)}`);
      }
    }
    const plans = planProviders(
      [...Array.from(indexedDefaults.values(), (provider) => ({ provider })), ...providers],
      graph,
    );
    validateApplicationDependencies(
      [...configuration.applicationLayers, ...configuration.executions],
      plans,
      graph,
    );
    return { graph, providers: plans, readonlyTokens, ...configuration };
  }
}
