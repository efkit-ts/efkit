import type { ModuleClass, ModuleGraph, ModuleUse } from "../types/core.js";
import { assertLazyModuleOptions } from "./assert-lazy-module-options.js";
import { assertLazyModuleResult } from "./assert-lazy-module-result.js";
import { isLazyModuleOptions } from "./is-lazy-module-options.js";

function resolveUse(
  use: ModuleUse,
  graph: ModuleGraph,
  resolve: (module: ModuleClass) => readonly unknown[],
): ModuleUse {
  const { options, owner, module } = use;
  if (!isLazyModuleOptions(options)) {
    return use;
  }
  assertLazyModuleOptions(options, owner, module);
  const dependencies = (options.inject ?? []).map((dependency) => {
    if (!graph.visible.get(owner)?.has(dependency)) {
      throw new Error(
        `${owner.name} cannot inject options from inaccessible module: ${dependency.name}`,
      );
    }
    return Object.freeze(resolve(dependency).filter((value) => value !== undefined));
  });
  let result: unknown;
  try {
    result = options.useFactory(...dependencies);
  } catch (cause) {
    throw new Error(`${owner.name} failed resolving lazy options for ${module.name}`, { cause });
  }
  assertLazyModuleResult(result, owner, module);
  return Object.freeze({ ...use, options: result });
}

export function resolveModuleOptions(
  graph: ModuleGraph,
  importsByTarget: ReadonlyMap<ModuleClass, readonly ModuleUse[]>,
  rootConfiguration: readonly unknown[],
) {
  const configuration = new Map<ModuleClass, readonly unknown[]>();
  const uses = new Map<ModuleUse, ModuleUse>();
  const resolving = new Set<ModuleClass>();

  function resolve(module: ModuleClass): readonly unknown[] {
    const cached = configuration.get(module);
    if (cached !== undefined) {
      return cached;
    }
    if (resolving.has(module)) {
      const path = [...resolving];
      const cycle = [...path.slice(path.indexOf(module)), module];
      throw new Error(`Lazy module option cycle: ${cycle.map((item) => item.name).join(" -> ")}`);
    }
    resolving.add(module);
    const options = (importsByTarget.get(module) ?? []).map((use) => {
      const resolved = resolveUse(use, graph, resolve);
      if (resolved !== use) {
        uses.set(use, resolved);
      }
      return resolved.options;
    });
    if (module === graph.root) {
      options.push(...rootConfiguration);
    }
    configuration.set(module, options);
    resolving.delete(module);
    return options;
  }

  for (const module of graph.modules) {
    resolve(module);
  }
  return {
    graph:
      uses.size === 0
        ? graph
        : Object.freeze({
            ...graph,
            uses: Object.freeze(graph.uses.map((use) => uses.get(use) ?? use)),
          }),
    configuration,
  };
}
