import { Module } from "./decorators/module.js";
import { Effect } from "effect";
import type {
  ConfigurableModule,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
  Provider,
} from "./types/core.js";

export interface ProviderModuleOptions {
  readonly provide: readonly Provider[];
}

@Module<ConfigurableModule<ProviderModuleOptions | undefined>>()
export class ProviderModule implements ModuleLifecycle {
  static configure(
    options: readonly (ProviderModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const owners = graph.uses
      .filter((use) => use.module === ProviderModule)
      .map((use) => use.owner);
    if (graph.root === ProviderModule) {
      owners.push(ProviderModule);
    }
    return {
      ownedProviders: options.flatMap((option, index) => {
        const owner = owners[index];
        if (!owner) {
          throw new Error("Missing provider module owner");
        }
        return (option?.provide ?? []).map((provider) => ({ owner, provider }));
      }),
    };
  }

  onStartupInit() {
    return Effect.logDebug("Provider bindings initialized");
  }
}
