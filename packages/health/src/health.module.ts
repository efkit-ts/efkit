import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  Provider,
  ServiceClass,
  Token,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import { Effect } from "effect";
import type { HealthService } from "./contracts/abstracts/health-service.js";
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
  /** Services whose `health()` is checked. Each is built in the importing module's scope. */
  readonly services?: readonly ServiceClass<HealthService>[];
}

export interface HealthCheckRegistry {
  add(probe: HealthProbe): void;
  readonly probes: readonly HealthProbe[];
}

@Module({
  visibility: "global",
})
export class HealthModule {
  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => HealthModuleOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof HealthModule, HealthModuleOptions> {
    return {
      module: HealthModule,
      factory: factory as (...values: never[]) => HealthModuleOptions,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(config: ModuleConfig<HealthModuleOptions>, context: ApplicationHookContext) {
    const options = config.registrations.map(({ options }) => options);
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
    const checks = serviceChecks(config.registrations);
    for (const { registration, service, provider } of checks) {
      context.useLayer(service, registration);
      context.useLayer(provider, registration);
    }
    const providers: readonly Provider[] = [
      { token: HealthOptions, use: merged },
      {
        token: HealthRegistry,
        *use() {
          const services: HealthServiceCheck[] = [];
          for (const { token } of checks) {
            services.push(yield* serviceKey(token));
          }
          const registry = new HealthRegistry(services);
          for (const probe of merged.probes) {
            registry.add(probe);
          }
          return registry;
        },
      },
      {
        token: HealthProbes,
        *use() {
          return yield* serviceKey(HealthRegistry);
        },
      },
      {
        token: HealthController,
        *use() {
          return new HealthController(yield* serviceKey(HealthRegistry));
        },
      },
    ];
    for (const provider of providers) {
      context.useLayer(provider);
    }
  }
}
