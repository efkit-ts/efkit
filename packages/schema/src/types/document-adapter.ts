import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";

export interface DocumentAdapter {
  readonly path?: string;
  generate(graph: ModuleGraph, owner: ModuleClass | undefined): unknown;
}
