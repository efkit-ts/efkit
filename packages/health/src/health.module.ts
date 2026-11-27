import type { ConfigurableModule, ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import { Module } from "@effex/core";
import { Effect } from "effect";
import type { HealthServiceCheck } from "./types/health.js";
import { serviceChecks } from "./planning/service-checks.js";
import { HealthController } from "./services/health-controller.js";
import { HealthRegistry } from "./services/health-registry.js";
import { HealthOptions } from "./tokens/health-options.js";
import { HealthProbes } from "./tokens/health-probes.js";

export type HealthProbe = () => Effect.Effect<void, unknown> | Promise<void> | void;

export interface HealthModuleOptions {
  readonly path?: string;
  readonly livePath?: string;
  readonly readyPath?: string;
  readonly probes?: readonly HealthProbe[];
}

export interface HealthCheckRegistry {
  add(probe: HealthProbe): void;
  readonly probes: readonly HealthProbe[];
}

@Module<ConfigurableModule<HealthModuleOptions | undefined>>({
  visibility: "global",
})
export class HealthModule {
  static configure(
    options: readonly (HealthModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const merged = {
      path: "/health",
      livePath: "/health/live",
      readyPath: "/health/ready",
      probes: [] as HealthProbe[],
    };
    for (const option of options) {
      if (option?.path) {
        merged.path = option.path;
      }
      if (option?.livePath) {
        merged.livePath = option.livePath;
      }
      if (option?.readyPath) {
        merged.readyPath = option.readyPath;
      }
      if (option?.probes) {
        merged.probes.push(...option.probes);
      }
    }
    const checks = serviceChecks(graph);
    return {
      ownedProviders: checks.map(({ owner, provider }) => ({ owner, provider })),
      ownedServices: checks.map(({ owner, service }) => ({ owner, service })),
      grants: checks.map(({ token }) => ({ owner: HealthModule, token })),
      provide: [
        { token: HealthOptions, useValue: merged },
        {
          token: HealthRegistry,
          inject: checks.map(({ token }) => token),
          useFactory: (...services: HealthServiceCheck[]) => {
            const registry = new HealthRegistry(services);
            for (const probe of merged.probes) {
              registry.add(probe);
            }
            return registry;
          },
        },
        {
          token: HealthProbes,
          inject: [HealthRegistry],
          useFactory: (registry: HealthRegistry) => registry,
        },
        {
          token: HealthController,
          inject: [HealthRegistry],
          useFactory: (registry: HealthRegistry) => new HealthController(registry),
        },
      ],
    };
  }
}
