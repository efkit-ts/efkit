import type { MetadataReader } from "../services/metadata-registry.js";
import type { ModuleClass, Provider } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { canAccessProvider } from "../providers/can-access-provider.js";
import { createModuleGraph } from "./module-graph.js";
import { resolveModuleOptions } from "./resolve-module-options.js";

export interface OwnedProvider {
  readonly provider: Provider;
  readonly owners?: ReadonlySet<ModuleClass>;
  /** Modules handed this binding by an owner's registration; they may use it and nothing else of the owner. */
  readonly receivers?: ReadonlySet<ModuleClass>;
}

export function compose(
  root: ModuleClass,
  metadata: MetadataReader,
  rootConfiguration: readonly unknown[] = [],
) {
  const { graph: unresolved, earlyProviders } = createModuleGraph(root, metadata);
  const { graph, configuration } = resolveModuleOptions(unresolved, rootConfiguration);
  const providers: OwnedProvider[] = [...earlyProviders];
  const explicit = new Map(providers.map((entry) => [entry.provider.token, entry]));
  const globals = new Set<ModuleClass>();
  for (const module of graph.modules) {
    if (metadata.get(coreMetadata.module, module)?.visibility === "global") {
      globals.add(module);
    }
    const binding = explicit.get(module);
    if (binding) {
      if (!canAccessProvider(module, binding.owners, graph)) {
        throw new Error(`${module.name} cannot access provider: ${module.name}`);
      }
    } else {
      providers.push({ provider: { token: module, useClass: module }, owners: new Set([module]) });
    }
  }
  return { graph, providers, configuration, globals };
}
