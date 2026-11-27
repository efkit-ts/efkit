import type { ServiceClass } from "@effex/core/contracts";
import { createToken } from "@effex/core";
import type { HealthService } from "../contracts/abstracts/health-service.js";

export const healthServices =
  createToken<readonly ServiceClass<HealthService>[]>("health/services");
