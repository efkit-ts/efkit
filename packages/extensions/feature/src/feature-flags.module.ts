import type {
  ConfiguredModule,
  LazyOptions,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import type { FeatureFlagsModuleOptions } from "./types/feature-flags.js";
import { FeatureFlagAdapter } from "./contracts/abstracts/feature-flag-adapter.js";
import { isFeatureFlagAdapter } from "./runtime/is-feature-flag-adapter.js";

/**
 * Binds the application's one `FeatureFlagAdapter`. Its global visibility lets every module's
 * features read the adapter, so a module with features imports nothing.
 */
@Module({ visibility: "global" })
export class FeatureFlagsModule implements ModuleLifecycle<FeatureFlagsModuleOptions> {
  static configure(
    options: LazyOptions<FeatureFlagsModuleOptions>,
  ): ConfiguredModule<typeof FeatureFlagsModule, FeatureFlagsModuleOptions> {
    return { module: FeatureFlagsModule, options };
  }

  onStartupInit(module: ModuleContext<FeatureFlagsModuleOptions>) {
    const uses = module.uses.filter((use) => use.source === "import");
    if (uses.length > 1) {
      throw new Error("Feature flags are configured more than once");
    }
    const use = uses[0];
    const { adapter } = use?.options ?? {};
    if (!use || !isFeatureFlagAdapter(adapter)) {
      throw new TypeError("UseFeatureFlags requires an adapter");
    }
    if ("evaluate" in adapter) {
      module.useLayer({ token: FeatureFlagAdapter, use: adapter });
      return;
    }
    // A definition builds its adapter in the declaring module's scope and hands it to this module.
    const { token, provider } = adapter;
    module.useLayer(provider, use);
    module.useLayer({
      token: FeatureFlagAdapter,
      *use() {
        return yield* serviceKey(token);
      },
    });
  }
}
