import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";

export interface DocumentAdapter {
  generate(graph: ModuleGraph, owner: ModuleClass | undefined): unknown;
}
