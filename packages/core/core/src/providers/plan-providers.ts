import type { OwnedProvider } from "../composition/compose.js";
import type { ModuleGraph, ProviderPlan, Token } from "../types/core.js";
import { assertLifetimeEdge } from "./assert-lifetime-edge.js";
import { canAccessLayerService } from "./can-access-layer-service.js";
import { canAccessProvider } from "./can-access-provider.js";
import { createProviderPlan } from "./create-provider-plan.js";
import { tokenName as name } from "./token-name.js";
import { validateProvider } from "./validate-provider.js";

function orderPlans(plans: ReadonlyMap<Token, ProviderPlan>, graph: ModuleGraph): ProviderPlan[] {
  const ordered: ProviderPlan[] = [];
  const visiting: Token[] = [];
  const positions = new Map<Token, number>();
  const visited = new Set<Token>();
  function visit(token: Token): void {
    const cycle = positions.get(token);
    if (cycle !== undefined) {
      throw new Error(
        `Provider cycle: ${[...visiting.slice(cycle), token].map(name).join(" -> ")}`,
      );
    }
    if (visited.has(token)) {
      return;
    }
    const plan = plans.get(token);
    if (!plan) {
      throw new Error(`Missing provider: ${name(token)}`);
    }
    positions.set(token, visiting.length);
    visiting.push(token);
    for (const dependency of plan.dependencies) {
      const target = plans.get(dependency);
      if (!target) {
        if (canAccessLayerService(dependency, plan.owners, plans.values(), graph)) {
          continue;
        }
        throw new Error(`Missing provider: ${name(dependency)}`);
      }
      for (const owner of plan.owners ?? []) {
        if (!canAccessProvider(owner, target.owners, graph, target.receivers)) {
          throw new Error(`${owner.name} cannot access provider: ${name(dependency)}`);
        }
      }
      assertLifetimeEdge(plan, dependency, target.lifetime);
      visit(dependency);
    }
    visiting.pop();
    positions.delete(token);
    visited.add(token);
    ordered.push(plan);
  }

  for (const [token, plan] of plans) {
    if ("useLayer" in plan.provider) {
      visit(token);
    }
  }
  for (const token of plans.keys()) {
    visit(token);
  }
  return ordered;
}

export function planProviders(
  providers: readonly OwnedProvider[],
  graph: ModuleGraph,
  cached?: ReadonlyMap<OwnedProvider, ProviderPlan>,
): ProviderPlan[] {
  const plans = new Map<Token, ProviderPlan>();
  const selected = new Map<Token, OwnedProvider>();
  const moduleTokens = new Set<Token>(graph.modules);
  for (const candidate of providers) {
    const { provider } = candidate;
    validateProvider(provider);
    if (selected.has(provider.token) && !provider.replace) {
      throw new Error(`Duplicate provider: ${name(provider.token)}`);
    }
    selected.set(provider.token, candidate);
  }
  for (const candidate of selected.values()) {
    const { provider, owners } = candidate;
    const ordinary =
      cached?.get(candidate) ?? createProviderPlan(provider, owners, graph, moduleTokens);
    const plan = candidate.receivers ? { ...ordinary, receivers: candidate.receivers } : ordinary;
    plans.set(provider.token, plan);
  }
  return orderPlans(plans, graph);
}
