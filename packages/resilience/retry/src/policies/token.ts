import type { InjectionToken } from "@efkit/core/contracts";
import type { RetryOptions } from "../types/retry.js";

export function policyToken(name: string | symbol): InjectionToken<RetryOptions> {
  if (typeof name === "symbol") {
    return name;
  }
  if (typeof name !== "string" || !name.trim()) {
    throw new TypeError("Retry policy name must be a nonempty string or symbol");
  }
  return Symbol.for(`efkit:retry:${name}`);
}
