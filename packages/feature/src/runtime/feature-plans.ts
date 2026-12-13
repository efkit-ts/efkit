import { Predicate } from "effect";
import type { FeaturePlan } from "../types/feature.js";

const plans = new Map<symbol, FeaturePlan>();

/** Records the declaration of `token`, or reads the one recorded for it. */
export function featurePlans(token: unknown, plan?: FeaturePlan): FeaturePlan | undefined {
  if (!Predicate.isSymbol(token)) {
    return undefined;
  }
  if (plan) {
    plans.set(token, plan);
  }
  return plans.get(token);
}
