import type { Unleash } from "unleash-client";
import { FeatureFlagAdapter, type FeatureSubject } from "@efkit/feature";
import { unleashContext } from "../runtime/context.js";

/**
 * Evaluates a flag with `getVariant(key, context)`: the name of the variant it selects, or,
 * when it selects none, whether the toggle is enabled.
 */
export class UnleashAdapter extends FeatureFlagAdapter {
  constructor(private readonly client: Unleash) {
    super();
  }

  evaluate(key: string, subject: FeatureSubject): boolean | string {
    const variant = this.client.getVariant(key, unleashContext(subject));
    // A selected variant is enabled; any other answer carries the toggle's state.
    return variant.enabled ? variant.name : variant.feature_enabled === true;
  }

  destroy(): void {
    this.client.destroy();
  }
}
