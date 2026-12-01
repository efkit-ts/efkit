import type { ModuleClass, ModuleConfig, Provider, ServiceClass } from "@effex/core/contracts";
import { createToken, invoke } from "@effex/core";
import { Context, Effect, Scope } from "effect";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import type { HealthModuleOptions } from "../health.module.js";
import type { HealthServiceCheck } from "../types/health.js";

type Registration = ModuleConfig<HealthModuleOptions>["registrations"][number];

function registrations(entries: readonly Registration[]) {
  const services = new Map<
    ServiceClass<HealthService>,
    { readonly owner: ModuleClass; readonly registration: Registration }
  >();
  for (const registration of entries) {
    for (const service of registration.options?.services ?? []) {
      if (typeof service !== "function") {
        throw new TypeError("Health service must be a class");
      }
      const previous = services.get(service);
      if (previous !== undefined && previous.owner !== registration.owner) {
        throw new TypeError(
          `${service.name} is registered as a health service by multiple modules`,
        );
      }
      services.set(service, previous ?? { owner: registration.owner, registration });
    }
  }
  return services;
}

export function serviceChecks(entries: readonly Registration[]) {
  return [...registrations(entries)].map(([service, { registration }]) => {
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
    return { registration, service, token, provider };
  });
}
