import type { ModuleClass, ModuleConfig, ModuleGraph, ModuleUse } from "../types/core.js";
import { snapshotModuleOptions } from "./snapshot-module-options.js";

/** The graph with its resolved uses, each module's registrations, and the options its hooks receive. */
export function collectModuleOptions(
  graph: ModuleGraph,
  uses: readonly ModuleUse[],
  rootConfiguration: readonly unknown[],
  rootIsSnapshot: boolean,
) {
  const registrations = new Map<ModuleClass, ModuleConfig["registrations"][number][]>(
    graph.modules.map((module) => [module, []]),
  );
  for (const use of uses) {
    registrations.get(use.module)!.push(
      Object.freeze({
        source: "import" as const,
        owner: use.owner,
        module: use.module,
        options: use.options,
        ...(use.visibility ? { visibility: use.visibility } : {}),
      }),
    );
  }
  for (const options of rootConfiguration) {
    registrations.get(graph.root)!.push(
      Object.freeze({
        source: "root" as const,
        owner: graph.root,
        module: graph.root,
        options: rootIsSnapshot ? options : snapshotModuleOptions(options),
      }),
    );
  }
  const configs = new Map(
    [...registrations].map(([module, entries]) => [
      module,
      Object.freeze({ registrations: Object.freeze(entries) }),
    ]),
  );
  const configuration = new Map(
    [...configs].map(([module, config]) => [
      module,
      Object.freeze(
        config.registrations.flatMap(({ options }) => (options === undefined ? [] : [options])),
      ),
    ]),
  );
  return {
    graph: Object.freeze({ ...graph, uses: Object.freeze(uses) }),
    configuration,
    configs,
  };
}
