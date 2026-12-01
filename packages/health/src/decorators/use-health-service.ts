import type { ServiceClass } from "@effex/core/contracts";
import { UseModule } from "@effex/core";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import { HealthModule } from "../health.module.js";

export interface UseHealthServiceOptions {
  readonly service: ServiceClass<HealthService>;
}

export function UseHealthService({ service }: UseHealthServiceOptions) {
  if (typeof service !== "function") {
    throw new TypeError("Health service must be a class");
  }
  return UseModule(HealthModule.configure(() => ({ services: [service] })));
}
