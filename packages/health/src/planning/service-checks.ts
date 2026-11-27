import type { ModuleClass, ModuleGraph, Provider, ServiceClass } from "@effex/core/contracts";
import { createToken, invoke } from "@effex/core";
import { Context, Effect, Scope } from "effect";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import type { HealthServiceCheck } from "../types/health.js";
import { healthServices } from "../metadata/services.js";

function registrations(graph: ModuleGraph) {
  const services = new Map<ServiceClass<HealthService>, ModuleClass>();
  for (const owner of graph.modules) {
    for (const service of graph.metadata.get(healthServices, owner) ?? []) {
      const previous = services.get(service);
      if (previous !== undefined && previous !== owner) {
        throw new TypeError(
          `${service.name} is registered as a health service by multiple modules`,
        );
      }
      services.set(service, owner);
    }
  }
  return services;
}

export function serviceChecks(graph: ModuleGraph) {
  return [...registrations(graph)].map(([service, owner]) => {
    const token = createToken<HealthServiceCheck>(`health/${service.name}`);
    const provider: Provider = {
      token,
      inject: [service],
      useEffect: (instance: HealthService) =>
        Effect.map(Effect.context<never>(), (context) => {
          if (typeof instance.health !== "function") {
            throw new TypeError(`${service.name}.health must be a function`);
          }
          const environment = Context.omit(Scope.Scope)(context);
          return {
            name: instance.name,
            run: () => invoke(() => instance.health()).pipe(Effect.provideContext(environment)),
          };
        }),
    };
    return { owner, service, token, provider };
  });
}
