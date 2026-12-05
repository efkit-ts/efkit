import type { ServiceClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { HealthService } from "../contracts/abstracts/health-service.js";
import { HealthModule, type HealthModuleOptions } from "../health.module.js";

export interface UseHealthServiceOptions {
  readonly service: ServiceClass<HealthService>;
}

/** Registers a `HealthService` class; the options, or a generator that reads what it needs. */
export const UseHealthService = createDecorator<
  UseHealthServiceOptions,
  undefined,
  Pick<HealthModuleOptions, "services">
>({
  name: "UseHealthService",
  input: "options-first",
  check: ({ service }) => {
    if (typeof service !== "function") {
      throw new TypeError("Health service must be a class");
    }
    return { services: [service] };
  },
  decorate: (options) => [UseModule(HealthModule.configure(options))],
});
