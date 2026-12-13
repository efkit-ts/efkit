import { createToken } from "@efkit/core/extension";
import type { HealthRegistry } from "../services/health-registry.js";

export const HealthProbes = createToken<HealthRegistry>("http/health-probes");
