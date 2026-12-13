import { UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { UseFeatureFlagsOptions } from "../types/feature.js";
import { FeatureFlagsModule } from "../feature-flags.module.js";
import { isFeatureFlagAdapter } from "../runtime/feature-flag-adapter.js";

/**
 * Registers the application's one flag adapter. Declare it once, on any module: every module
 * that registers features reads the adapter without importing it. The options are an object, or
 * a generator that reads the declaring module's providers.
 *
 * @example
 * @Module()
 * @UseFeatureFlags({ adapter: launchDarkly(sdkKey) })
 * class AppModule {}
 */
export const UseFeatureFlags = createDecorator<UseFeatureFlagsOptions, undefined>({
  name: "UseFeatureFlags",
  input: "options-first",
  check: ({ adapter }) => {
    if (!isFeatureFlagAdapter(adapter)) {
      throw new TypeError(
        "UseFeatureFlags requires a FeatureFlagAdapter instance or the definition an adapter function returns",
      );
    }
    return { adapter };
  },
  decorate: (options) => [UseModule(FeatureFlagsModule.configure(options))],
});
