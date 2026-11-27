import type { ModuleClass, ServiceClass } from "@effex/core/contracts";
import { UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import { HealthModule } from "../health.module.js";
import { healthServices } from "../metadata/services.js";

export interface UseHealthServiceOptions {
  readonly service: ServiceClass<HealthService>;
}

export function UseHealthService({ service }: UseHealthServiceOptions) {
  if (typeof service !== "function") {
    throw new TypeError("Health service must be a class");
  }
  return applyDecorators(
    (target: ModuleClass) => metadata.add(healthServices, target, service, true),
    UseModule(HealthModule),
  );
}
