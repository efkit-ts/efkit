import type { OwnedProvider } from "../composition/compose.js";
import type { ModuleClass, ModuleGraph, ProviderPlan, Token } from "../types/core.js";
import { ModuleContext } from "../services/module-context.js";
import { assertLifetimeEdge } from "./assert-lifetime-edge.js";
import { canAccessProvider } from "./can-access-provider.js";
import { createProviderPlan } from "./create-provider-plan.js";
import { providerLifetime } from "./provider-lifetime.js";
import { tokenName } from "./token-name.js";
import { validateProvider } from "./validate-provider.js";

export interface BootstrapDemand {
  readonly owner: ModuleClass;
  readonly token: Token;
  readonly requester: string;
}

export class BootstrapProviderPlanner {
  readonly #indexed = new Map<Token, OwnedProvider>();
  readonly #modules: ReadonlySet<Token>;
  readonly cache = new Map<OwnedProvider, ProviderPlan>();

  constructor(
    providers: readonly OwnedProvider[],
    private readonly graph: ModuleGraph,
  ) {
    this.#modules = new Set(graph.modules);
    for (const candidate of providers) {
      const { provider } = candidate;
      validateProvider(provider);
      if (this.#indexed.has(provider.token) && !provider.replace) {
        throw new Error(`Duplicate provider: ${tokenName(provider.token)}`);
      }
      this.#indexed.set(provider.token, candidate);
    }
  }

  demand(demands: readonly BootstrapDemand[], configInputs = false): ProviderPlan[] {
    const ordered: ProviderPlan[] = [];
    const visiting: Token[] = [];
    const positions = new Map<Token, number>();
    const visited = new Set<Token>();
    const visit = (token: Token, requester: string): void => {
      if (
        configInputs &&
        (this.#modules.has(token) || token === ModuleContext || token === ModuleContext.key)
      ) {
        throw new Error(
          `${requester} cannot use ${tokenName(token)} before configuration resolves`,
        );
      }
      const cycle = positions.get(token);
      if (cycle !== undefined) {
        throw new Error(
          `Provider cycle: ${[...visiting.slice(cycle), token].map(tokenName).join(" -> ")}`,
        );
      }
      if (visited.has(token)) {
        return;
      }
      const candidate = this.#indexed.get(token);
      if (!candidate) {
        throw new Error(
          `${requester} requires pre-init provider ${tokenName(token)}; a provider declared in an init hook cannot satisfy a pre-init dependency`,
        );
      }
      const lifetime = providerLifetime(candidate.provider);
      if (lifetime !== "singleton") {
        throw new Error(
          `${requester} cannot use ${lifetime} provider ${tokenName(token)} before startup; configuration and logger factories read singletons only`,
        );
      }
      let plan = this.cache.get(candidate);
      if (!plan) {
        plan = createProviderPlan(candidate.provider, candidate.owners, this.graph, this.#modules);
        this.cache.set(candidate, plan);
      }
      positions.set(token, visiting.length);
      visiting.push(token);
      for (const dependency of plan.dependencies) {
        const target = this.#indexed.get(dependency);
        if (target) {
          for (const owner of plan.owners ?? []) {
            if (!canAccessProvider(owner, target.owners, this.graph)) {
              throw new Error(
                `${requester}: ${owner.name} cannot access provider: ${tokenName(dependency)}`,
              );
            }
          }
          assertLifetimeEdge(plan, dependency, providerLifetime(target.provider));
        }
        visit(dependency, requester);
      }
      visiting.pop();
      positions.delete(token);
      visited.add(token);
      ordered.push(plan);
    };
    for (const demand of demands) {
      const candidate = this.#indexed.get(demand.token);
      if (candidate && !canAccessProvider(demand.owner, candidate.owners, this.graph)) {
        throw new Error(
          `${demand.requester}: ${demand.owner.name} cannot access provider: ${tokenName(demand.token)}`,
        );
      }
      visit(demand.token, demand.requester);
    }
    return ordered;
  }
}
