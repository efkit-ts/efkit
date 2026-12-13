import type { AdapterDefinition } from "@efkit/core/extension";
import type { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";

export interface FeatureFlagsModuleOptions {
  /**
   * An adapter instance, or what a prebuilt adapter returns: its token and the provider that
   * builds and closes it.
   */
  readonly adapter: FeatureFlagAdapter | AdapterDefinition<FeatureFlagAdapter>;
}
