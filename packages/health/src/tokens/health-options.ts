import { createToken } from "@effex/core/extension";
import type { HealthModuleOptions, HealthProbe } from "../health.module.js";

export const HealthOptions = createToken<
  Required<Pick<HealthModuleOptions, "path" | "livePath" | "readyPath">> & {
    readonly probes: readonly HealthProbe[];
  }
>("http/health-options");
