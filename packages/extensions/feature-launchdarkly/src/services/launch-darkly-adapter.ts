import type { LDClient, LDFlagValue } from "@launchdarkly/node-server-sdk";
import { FeatureFlagAdapter, type FeatureSubject } from "@efkit/feature";
import { launchDarklyContext } from "../runtime/context.js";

/** Evaluates a flag with `variation(key, context, default)`; an unknown flag evaluates to `null`. */
export class LaunchDarklyAdapter extends FeatureFlagAdapter {
  constructor(private readonly client: LDClient) {
    super();
  }

  evaluate(key: string, subject: FeatureSubject): Promise<LDFlagValue> {
    return this.client.variation(key, launchDarklyContext(subject), null);
  }

  close(): void {
    this.client.close();
  }
}
