import type { ModuleClass, ModuleGraph, Provider, ProviderPlan, Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { methodBindings } from "./method-bindings.js";

export function createProviderPlan(
  provider: Provider,
  owners: ReadonlySet<ModuleClass> | undefined,
  graph: ModuleGraph,
  moduleTokens: ReadonlySet<Token>,
): ProviderPlan {
  const useClass = provider.useClass;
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
