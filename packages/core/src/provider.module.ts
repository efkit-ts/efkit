import { DIContainer } from "./contracts/abstracts/di-container.js";
import { EffectDIContainer } from "./services/effect-di-container.js";
import type { ModuleContribution, ModuleGraph, Provider } from "./types/core.js";

export interface ProviderModuleOptions {
  readonly provide: readonly Provider[];
}

export class ProviderModule {
  static configure(
    options: readonly (ProviderModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const owners = graph.uses
      .filter((use) => use.module === ProviderModule)
      .map((use) => use.owner);
    if (graph.root === ProviderModule) owners.push(ProviderModule);
    return {
      provide: [{ token: DIContainer, useFactory: () => new EffectDIContainer() }],
      ownedProviders: options.flatMap((option, index) => {
        const owner = owners[index];
        if (!owner) throw new Error("Missing provider module owner");
        return (option?.provide ?? []).map((provider) => ({ owner, provider }));
      }),
    };
  }
}
