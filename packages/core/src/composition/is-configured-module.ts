import type { ConfiguredModule, Token } from "../types/core.js";
import { CONFIGURED_MODULE } from "./configured-module-brand.js";

export function isConfiguredModule(
  value: unknown,
): value is ConfiguredModule & { readonly inject: readonly Token[] } {
  return (
    typeof value === "object" &&
    value !== null &&
    CONFIGURED_MODULE in value &&
    value[CONFIGURED_MODULE] === true
  );
}
