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
import { classifyInput } from "../runtime/classify-input.js";
import { serviceBindings } from "../runtime/service-bindings.js";
import { methodBindings } from "./method-bindings.js";
import { providerLifetime } from "./provider-lifetime.js";
import { ScopedProvider } from "./scoped-provider.js";
import { tokenName } from "./token-name.js";

/** `serviceKey` facts of a class and every base class, deduplicated by identity. */
function serviceDependencies(service: ServiceClass, metadata: MetadataReader): Token[] {
  const tokens: Token[] = [];
  const seen = new Set<Token>();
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
  const input = "useLayer" in provider ? undefined : classifyInput(provider.use, "use");
  const useClass = input?.kind === "class" ? input.service : undefined;
  const lifetime = providerLifetime(provider);
  if (moduleTokens.has(provider.token) && lifetime !== "singleton") {
    throw new Error(`Module ${tokenName(provider.token)} must be a singleton`);
  }
  if (input?.kind === "value" && lifetime !== "singleton") {
    throw new TypeError(
      `Provider ${tokenName(provider.token)}: value and Layer providers are singletons`,
    );
  }
  let lazy: Set<Token> | undefined;
  if (useClass && useClass.length > 0) {
    throw new TypeError(
      `${useClass.name} is a class provider and must be constructible without arguments`,
    );
  }
  // A value or factory has no static dependencies; a factory's are discovered while it runs.
  let dependencies: readonly Token[] = [];
  let construct: ProviderPlan["construct"];
  if (useClass) {
    const bindings = methodBindings(useClass, graph.metadata);
    const services = serviceDependencies(useClass, graph.metadata);
    if (bindings.length || services.length) {
      let methodSlots: number[] = [];
      let serviceSlots: number[];
      if (bindings.length) {
        const ordered: Token[] = [];
        const slots = new Map<Token, number>();
        const slot = (token: Token): number => {
          const existing = slots.get(token);
          if (existing !== undefined) {
            return existing;
          }
          const index = ordered.length;
          slots.set(token, index);
          ordered.push(token);
          return index;
        };
        methodSlots = bindings.map(({ token }) => slot(token));
        serviceSlots = services.map(slot);
        dependencies = ordered;
      } else {
        dependencies = services;
        serviceSlots = services.map((_, index) => index);
      }
      lazy = new Set(
        services.filter((token) => !bindings.some((binding) => binding.token === token)),
      );
      construct = (values) => {
        const instance = Reflect.construct(useClass, []);
        if (typeof instance !== "object" || instance === null) {
          throw new TypeError(`${useClass.name} did not construct a service instance`);
        }
        bindings.forEach((binding, i) => {
          if (values[methodSlots[i]!] instanceof ScopedProvider) {
            throw new TypeError(
              `${useClass.name} method dependency ${tokenName(binding.token)} must be a singleton`,
            );
          }
          binding.bind(instance, values[methodSlots[i]!]);
        });
        services.forEach((token, i) => {
          const value = values[serviceSlots[i]!];
          if (value instanceof ScopedProvider) {
            serviceBindings.bindEffect(instance, token, value.resolve);
          } else {
            serviceBindings.bind(instance, token, value);
          }
        });
        return instance;
      };
    }
  }
  return {
    provider,
    ...(input ? { input } : {}),
    ...(owners ? { owners } : {}),
    dependencies,
    ...(construct ? { construct } : {}),
    module: moduleTokens.has(provider.token),
    lifetime,
    ...(lazy?.size ? { lazy } : {}),
  };
}
