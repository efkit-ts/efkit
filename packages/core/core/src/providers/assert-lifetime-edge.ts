import type { ProviderLifetime, ProviderPlan, Token } from "../types/core.js";
import { tokenName } from "./token-name.js";

/** Rejects a singleton that captures a request or transient value at construction. */
export function assertLifetimeEdge(
  plan: ProviderPlan,
  dependency: Token,
  targetLifetime: ProviderLifetime,
): void {
  if (
    plan.lifetime === "singleton" &&
    targetLifetime !== "singleton" &&
    !plan.lazy?.has(dependency)
  ) {
    throw new Error(
      `${tokenName(plan.provider.token)} is a singleton and cannot inject ${targetLifetime} provider ${tokenName(dependency)}; read it with yield* serviceKey(...) in a class method or give the consumer a ${targetLifetime} lifetime`,
    );
  }
}
