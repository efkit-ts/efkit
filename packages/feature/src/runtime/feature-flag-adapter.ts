import type { AdapterDefinition } from "@efkit/core/extension";
import { Context, Predicate } from "effect";
import type { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";

/** Whether `value` is an adapter instance or the definition an adapter function returns. */
export function isFeatureFlagAdapter(
  value: unknown,
): value is FeatureFlagAdapter | AdapterDefinition<FeatureFlagAdapter> {
  if (!Predicate.isObject(value)) {
    return false;
  }
  const candidate = value as {
    readonly evaluate?: unknown;
    readonly token?: unknown;
    readonly provider?: { readonly use?: unknown };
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
