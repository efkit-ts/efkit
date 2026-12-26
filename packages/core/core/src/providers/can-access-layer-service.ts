import * as Context from "effect/Context";
import type { ModuleClass, ModuleGraph, ProviderPlan, Token } from "../types/core.js";
import { canAccessProvider } from "./can-access-provider.js";

export function canAccessLayerService(
  token: Token,
  owners: ReadonlySet<ModuleClass> | undefined,
  plans: Iterable<ProviderPlan>,
  graph: ModuleGraph,
): boolean {
  if (!Context.isKey(token)) {
    return false;
  }
  const layers = [...plans].filter((plan) => "useLayer" in plan.provider);
  if (!owners) {
    return layers.length > 0;
  }
  for (const owner of owners) {
    if (!layers.some((plan) => canAccessProvider(owner, plan.owners, graph))) {
      return false;
    }
  }
  return layers.length > 0;
}
