import { LifecycleRunner } from "./lifecycle-runner.js";
import { compose } from "../composition/compose.js";
import { planProviders } from "../providers/plan-providers.js";
import type { MetadataReader } from "./metadata-registry.js";
import type { ModuleClass, ModuleComposer, ModuleDefinition, Provider } from "../types/core.js";

export class DefaultModuleComposer implements ModuleComposer {
  constructor(private readonly lifecycle: LifecycleRunner) {}

  compose(
    root: ModuleClass,
    metadata: MetadataReader,
    rootConfiguration: readonly unknown[] = [],
    defaultProviders: readonly Provider[] = [],
  ): ModuleDefinition {
    const { graph, providers } = compose(root, metadata, rootConfiguration);
    const explicit = new Set(providers.map(({ provider }) => provider.token));
    return {
      graph,
      providers: planProviders(
        [
          { provider: { token: LifecycleRunner, useValue: this.lifecycle } },
          ...defaultProviders
            .filter((provider) => !explicit.has(provider.token))
            .map((provider) => ({ provider })),
          ...providers,
        ],
        graph,
      ),
    };
  }
}
