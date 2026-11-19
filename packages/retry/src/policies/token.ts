import type { InjectionToken } from "@effex/core/contracts";
import type { RetryOptions } from "../types/retry.js";

export function policyToken(name: string | symbol): InjectionToken<RetryOptions> {
  if (typeof name === "symbol") {
    return name;
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new TypeError("Retry policy name must be a nonempty string or symbol");
  }
  return Symbol.for(`effex:retry:${name}`);
}
