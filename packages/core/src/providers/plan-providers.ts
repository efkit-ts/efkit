import { Context, Layer } from "effect";
import type { OwnedProvider } from "../composition/compose.js";
import type { ModuleClass, ModuleGraph, Provider, ProviderPlan, Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { canAccessLayerService } from "./can-access-layer-service.js";
import { canAccessProvider } from "./can-access-provider.js";
import { methodBindings } from "./method-bindings.js";
import { tokenName as name } from "./token-name.js";

const bindingKinds = ["useClass", "useValue", "useFactory", "useEffect", "useLayer"];

function validateProvider(provider: Provider): void {
  if (
    typeof provider.token !== "symbol" &&
    typeof provider.token !== "function" &&
    !Context.isKey(provider.token)
  ) {
    throw new TypeError("Provider tokens must be classes, symbols or Effect service keys");
  }
  let bindings = 0;
  for (const key of bindingKinds) {
    if (key in provider && ++bindings > 1) {
      break;
    }
  }
  if (bindings !== 1) {
    throw new Error(`Provider ${name(provider.token)} must have exactly one binding`);
  }
  if ("useLayer" in provider && !Layer.isLayer(provider.useLayer)) {
    throw new TypeError("useLayer must be an Effect Layer");
  }
}

function createPlan(
  provider: Provider,
  owners: ReadonlySet<ModuleClass> | undefined,
  graph: ModuleGraph,
  moduleTokens: ReadonlySet<Token>,
): ProviderPlan {
  const useClass = provider.useClass;
  if ("useClass" in provider && typeof useClass !== "function") {
    throw new TypeError(`Class provider ${name(provider.token)} must reference a class`);
  }
  const injection = useClass ? graph.metadata.get(coreMetadata.injection, useClass) : undefined;
  if (useClass && !injection && useClass.length !== 0) {
    throw new Error(
      `${useClass.name} has no generated injection metadata; enable @effex/compiler or use a factory provider`,
    );
  }
  let dependencies: readonly Token[] = [];
  if (useClass) {
    dependencies = injection?.dependencies() ?? [];
  } else if (provider.useFactory || provider.useEffect) {
    dependencies = provider.inject ?? [];
  }
  let construct = injection?.construct;
  if (useClass) {
    const bindings = methodBindings(useClass, graph.metadata);
    if (bindings.length) {
      const arity = dependencies.length;
      dependencies = [...dependencies, ...bindings.map(({ token }) => token)];
      construct = (values) => {
        const args = values.slice(0, arity);
        const instance = injection?.construct
          ? injection.construct(args)
          : Reflect.construct(useClass, args);
        if (typeof instance !== "object" || instance === null) {
          throw new TypeError(`${useClass.name} did not construct a service instance`);
        }
        bindings.forEach((binding, i) => binding.bind(instance, values[arity + i]));
        return instance;
      };
    }
  }
  return {
    provider,
    ...(owners ? { owners } : {}),
    dependencies,
    ...(construct ? { construct } : {}),
    module: moduleTokens.has(provider.token),
  };
}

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
        if (!canAccessProvider(owner, dependency, target.owners, graph)) {
          throw new Error(`${owner.name} cannot access provider: ${name(dependency)}`);
        }
      }
      visit(dependency);
    }
    visiting.pop();
    positions.delete(token);
    visited.add(token);
    ordered.push(plan);
  }

  for (const [token, plan] of plans) {
    if (plan.provider.useLayer) {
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
): ProviderPlan[] {
  const plans = new Map<Token, ProviderPlan>();
  const moduleTokens = new Set<Token>(graph.modules);
  for (const { provider, owners } of providers) {
    validateProvider(provider);
    if (plans.has(provider.token) && !provider.replace) {
      throw new Error(`Duplicate provider: ${name(provider.token)}`);
    }
    const plan = createPlan(provider, owners, graph, moduleTokens);
    plans.set(provider.token, plan);
  }
  return orderPlans(plans, graph);
}
