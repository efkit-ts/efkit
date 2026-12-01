import type { MetadataReader } from "../services/metadata-registry.js";
import type { ModuleClass, ModuleGraph } from "../types/core.js";
import { createModuleGraph } from "../composition/module-graph.js";
import { resolveModuleOptions } from "../composition/resolve-module-options.js";

export function inspectModuleGraph(
  root: ModuleClass,
  metadata: MetadataReader,
  rootConfiguration: readonly unknown[] = [],
): ModuleGraph {
  const { graph } = createModuleGraph(root, metadata);
  return resolveModuleOptions(graph, rootConfiguration).graph;
}
