import { Context, Predicate } from "effect";
import type { FeatureFlagsModuleOptions } from "../types/feature-flags.js";

/** Whether `value` is an adapter instance, or the definition a prebuilt adapter returns. */
export function isFeatureFlagAdapter(
  value: unknown,
): value is FeatureFlagsModuleOptions["adapter"] {
  if (!Predicate.isObject(value)) {
    return false;
  }
  const candidate = value as {
    readonly evaluate?: unknown;
    readonly token?: unknown;
    readonly provider?: unknown;
  };
  if (Predicate.isFunction(candidate.evaluate)) {
    return true;
  }
  return (
    (Predicate.isSymbol(candidate.token) ||
      Predicate.isFunction(candidate.token) ||
      Context.isKey(candidate.token)) &&
    Predicate.isObject(candidate.provider)
  );
}
