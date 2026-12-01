import type { ModuleClass, ModuleGraph, ProviderPlan, Token } from "../types/core.js";
import { canAccessLayerService } from "./can-access-layer-service.js";
import { canAccessProvider } from "./can-access-provider.js";
import { tokenName } from "./token-name.js";

export function validateApplicationDependencies(
  declarations: readonly { readonly owner: ModuleClass; readonly inject?: readonly Token[] }[],
  plans: readonly ProviderPlan[],
  graph: ModuleGraph,
): void {
  const indexed = new Map(plans.map((plan) => [plan.provider.token, plan]));
  for (const declaration of declarations) {
    for (const token of declaration.inject ?? []) {
      const dependency = indexed.get(token);
      if (!dependency) {
        if (canAccessLayerService(token, new Set([declaration.owner]), plans, graph)) {
          continue;
        }
        throw new Error(`Missing provider: ${tokenName(token)}`);
      }
      if (!canAccessProvider(declaration.owner, dependency.owners, graph, dependency.receivers)) {
        throw new Error(`${declaration.owner.name} cannot access provider: ${tokenName(token)}`);
      }
    }
  }
}
