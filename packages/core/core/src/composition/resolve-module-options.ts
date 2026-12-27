import * as Context from "effect/Context";
import type { ModuleClass, ModuleGraph, ModuleUse } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";
import { classifyInput } from "../runtime/classify-input.js";
import { isLazy } from "../runtime/is-lazy.js";
import { lazy } from "../runtime/lazy.js";
import { serviceKeys } from "../runtime/service-keys.js";
import { assertLazyModuleResult } from "./assert-lazy-module-result.js";
import { isConfiguredModule } from "./is-configured-module.js";
import { collectModuleOptions } from "./module-options.js";
import { snapshotModuleOptions } from "./snapshot-module-options.js";

class InspectionDependencyError extends Error {}

function failed(owner: ModuleClass, module: ModuleClass, cause: unknown): Error {
  return new Error(`${owner.name} failed resolving configuration factory for ${module.name}`, {
    cause,
  });
}

/**
 * Resolves one configured use without running anything that needs a provider: a value is used as it
 * is, and so is a generator that returns without yielding. Any other generator defers the use.
 */
function resolveUse(use: ModuleUse, deferInjected: boolean): ModuleUse {
  const { options, owner, module } = use;
  if (!isConfiguredModule(options)) {
    return Object.freeze({ ...use });
  }
  const input = options.options;
  const known = lazy(input).known;
  if (known) {
    return Object.freeze({ ...use, options: snapshotModuleOptions(known.value) });
  }
  const { run } = classifyInput(input, "options") as { run: () => Iterator<unknown> };
  let result: IteratorResult<unknown>;
  try {
    const iterator = run();
    // An async generator is deferred without stepping it; a `Lazy` handle with a known value is
    // sent back like the factory driver does.
    result = Symbol.asyncIterator in iterator ? { done: false, value: undefined } : iterator.next();
    while (!result.done && isLazy(result.value) && result.value.known) {
      result = iterator.next(result.value.known.value);
    }
    if (!result.done) {
      // Closing runs the generator's `finally` blocks without finishing its work.
      iterator.return?.();
    }
  } catch (cause) {
    throw failed(owner, module, cause);
  }
  if (!result.done) {
    const name = inspectionName(result.value);
    if (!deferInjected) {
      throw new Error(
        `${owner.name} failed resolving ${name} for ${module.name} configuration; inspection requires a value or a generator that yields nothing`,
        { cause: new InspectionDependencyError(`${owner.name} requires DI to resolve ${name}`) },
      );
    }
    return Object.freeze({ ...use, options: undefined, deferred: true });
  }
  assertLazyModuleResult(result.value, owner, module);
  return Object.freeze({ ...use, options: snapshotModuleOptions(result.value) });
}

function inspectionName(value: unknown): string {
  if (!Context.isKey(value)) {
    return "a dependency";
  }
  // A `serviceKey` key stands for its class or symbol token.
  return tokenName(serviceKeys.tokenOf(value.key) ?? value);
}

export function resolveModuleOptions(
  graph: ModuleGraph,
  rootConfiguration: readonly unknown[],
  rootIsSnapshot = false,
  deferInjected = false,
) {
  return collectModuleOptions(
    graph,
    graph.uses.map((use) => resolveUse(use, deferInjected)),
    rootConfiguration,
    rootIsSnapshot,
  );
}
