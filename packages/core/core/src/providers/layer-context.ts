import * as Context from "effect/Context";
import type { ModuleClass, ModuleGraph, Provider } from "../types/core.js";
import { canAccessProvider } from "./can-access-provider.js";

export interface LayerBinding {
  readonly provider: Provider;
  readonly owners?: ReadonlySet<ModuleClass>;
  readonly value: unknown;
}

export function layerContext(
  bindings: Iterable<LayerBinding>,
  graph: ModuleGraph,
  owners?: ReadonlySet<ModuleClass>,
): Context.Context<never> {
  let context = Context.empty();
  for (const binding of bindings) {
    if (!("useLayer" in binding.provider) || !Context.isContext(binding.value)) {
      continue;
    }
    if (owners && [...owners].some((owner) => !canAccessProvider(owner, binding.owners, graph))) {
      continue;
    }
    context = Context.merge(context, binding.value);
  }
  return context;
}
