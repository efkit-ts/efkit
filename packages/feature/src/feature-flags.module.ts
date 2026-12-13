import type {
  ConfiguredModule,
  LazyOptions,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import type { UseFeatureFlagsOptions } from "./types/feature.js";
import { FeatureFlagAdapter } from "./contracts/abstracts/feature-flag-adapter.js";
import { isFeatureFlagAdapter } from "./runtime/feature-flag-adapter.js";

/**
 * Binds the application's one `FeatureFlagAdapter`. Its global visibility lets every module's
 * features read the adapter, so a module with features imports nothing.
 */
@Module({ visibility: "global" })
export class FeatureFlagsModule implements ModuleLifecycle<UseFeatureFlagsOptions> {
  static configure(
    options: LazyOptions<UseFeatureFlagsOptions>,
  ): ConfiguredModule<typeof FeatureFlagsModule, UseFeatureFlagsOptions> {
    return { module: FeatureFlagsModule, options };
  }

  onStartupInit(module: ModuleContext<UseFeatureFlagsOptions>) {
    const uses = module.uses.filter((use) => use.source === "import");
    if (uses.length > 1) {
      throw new Error(
        "UseFeatureFlags is declared more than once: one adapter serves the application",
      );
    }
    const use = uses[0];
    const { adapter } = use?.options ?? {};
    if (!use || !isFeatureFlagAdapter(adapter)) {
      throw new TypeError(
        "FeatureFlagsModule requires an adapter: declare it with UseFeatureFlags",
      );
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
