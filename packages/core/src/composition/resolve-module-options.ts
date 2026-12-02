import type { ModuleClass, ModuleConfig, ModuleGraph, ModuleUse, Token } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";
import { assertLazyModuleResult } from "./assert-lazy-module-result.js";
import { isConfiguredModule } from "./is-configured-module.js";
import { snapshotModuleOptions } from "./snapshot-module-options.js";

class InspectionDependencyError extends Error {}

function resolveUse(
  use: ModuleUse,
  read: (owner: ModuleClass, token: Token) => unknown,
  deferInjected: boolean,
): ModuleUse {
  const { options, owner, module } = use;
  if (!isConfiguredModule(options)) {
    return Object.freeze({ ...use });
  }
  if (deferInjected && options.inject.length > 0) {
    return Object.freeze({ ...use, options: undefined, deferred: true });
  }
  const values = options.inject.map((token) => {
    try {
      return read(owner, token);
    } catch (cause) {
      const hint =
        cause instanceof InspectionDependencyError
          ? "; inspection requires a zero-dependency factory capturing explicit values"
          : "";
      throw new Error(
        `${owner.name} failed resolving ${tokenName(token)} for ${module.name} configuration${hint}`,
        { cause },
      );
    }
  });
  let result: unknown;
  try {
    result = Reflect.apply(options.factory, undefined, values);
  } catch (cause) {
    throw new Error(`${owner.name} failed resolving configuration factory for ${module.name}`, {
      cause,
    });
  }
  assertLazyModuleResult(result, owner, module);
  return Object.freeze({ ...use, options: snapshotModuleOptions(result) });
}

export function resolveModuleOptions(
  graph: ModuleGraph,
  rootConfiguration: readonly unknown[],
  read: (owner: ModuleClass, token: Token) => unknown = (owner, token) => {
    throw new InspectionDependencyError(`${owner.name} requires DI to resolve ${tokenName(token)}`);
  },
  rootIsSnapshot = false,
  deferInjected = false,
) {
  const registrations = new Map<ModuleClass, ModuleConfig["registrations"][number][]>(
    graph.modules.map((module) => [module, []]),
  );
  const uses = graph.uses.map((use) => {
    const resolved = resolveUse(use, read, deferInjected);
    registrations.get(use.module)!.push(
      Object.freeze({
        source: "import" as const,
        owner: use.owner,
        module: use.module,
        options: resolved.options,
        ...(use.visibility ? { visibility: use.visibility } : {}),
      }),
    );
    return resolved;
  });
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
