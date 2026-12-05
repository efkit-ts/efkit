import type { ConfiguredModule } from "../types/core.js";
import { CONFIGURED_MODULE } from "./configured-module-brand.js";

export function isConfiguredModule(value: unknown): value is ConfiguredModule {
  return (
    typeof value === "object" &&
    value !== null &&
    CONFIGURED_MODULE in value &&
    value[CONFIGURED_MODULE] === true
  );
}
