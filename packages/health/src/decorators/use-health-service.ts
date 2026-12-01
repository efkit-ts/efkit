import type { ServiceClass, Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import { UseModule } from "@effex/core";
import { lazyModule } from "@effex/core/extension";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import { HealthModule } from "../health.module.js";

export interface UseHealthServiceOptions {
  readonly service: ServiceClass<HealthService>;
}

export function UseHealthService<const Deps extends readonly Token[] = []>(
  options: LazyOptions<UseHealthServiceOptions, Deps>,
) {
  return UseModule(
    lazyModule(HealthModule, options, ({ service }) => {
      if (typeof service !== "function") {
        throw new TypeError("Health service must be a class");
      }
      return { services: [service] };
    }),
  );
}
