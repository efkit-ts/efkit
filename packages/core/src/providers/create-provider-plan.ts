import type { MetadataReader } from "../services/metadata-registry.js";
import type {
  ModuleClass,
  ModuleGraph,
  Provider,
  ProviderPlan,
  ServiceClass,
  Token,
} from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { serviceBindings } from "../runtime/service-bindings.js";
import { methodBindings } from "./method-bindings.js";

/** `serviceKey` facts of a class and every base class, deduplicated by identity. */
function serviceDependencies(
  service: ServiceClass,
  metadata: MetadataReader,
  seen: Set<Token>,
): Token[] {
  const tokens: Token[] = [];
  for (
    let klass: object | null = service;
    klass !== null && klass !== Function.prototype;
    klass = Object.getPrototypeOf(klass)
  ) {
    for (const token of metadata.get(coreMetadata.serviceDependencies, klass)?.dependencies() ??
      []) {
      if (!seen.has(token)) {
        seen.add(token);
        tokens.push(token);
      }
    }
  }
  return tokens;
}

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
    const seen = new Set(dependencies);
    for (const { token } of bindings) {
      seen.add(token);
    }
    const services = serviceDependencies(useClass, graph.metadata, seen);
    if (bindings.length || services.length) {
      const arity = dependencies.length;
      dependencies = [...dependencies, ...bindings.map(({ token }) => token), ...services];
      construct = (values) => {
        const args = values.slice(0, arity);
        const instance = injection?.construct
          ? injection.construct(args)
          : Reflect.construct(useClass, args);
        if (typeof instance !== "object" || instance === null) {
          throw new TypeError(`${useClass.name} did not construct a service instance`);
        }
        bindings.forEach((binding, i) => binding.bind(instance, values[arity + i]));
        const bound = arity + bindings.length;
        services.forEach((token, i) => serviceBindings.bind(instance, token, values[bound + i]));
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
