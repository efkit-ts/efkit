import type { ModuleClass } from "@efkit/core/contracts";
import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { UseFeaturesStatics } from "../types/use-features.js";
import { featureDeclarations } from "../services/feature-declarations.js";
import { featureProviders } from "../services/feature-providers.js";

const useFeatures = createDecorator<object, UseFeaturesStatics>({
  name: "UseFeatures",
  input: "statics-first",
  defaults: {},
  decorate: (_options, statics) => {
    if (!statics || !Array.isArray(statics.features)) {
      throw new TypeError("UseFeatures requires an array of features");
    }
    return statics.features.flatMap((feature) => {
      const declaration = featureDeclarations(feature);
      if (!declaration) {
        throw new TypeError(
          `${String(feature)} is not a feature: declare it with Feature.enable or Feature.variant`,
        );
      }
      return featureProviders(feature, declaration).map((provider) => UseLayer(provider));
    });
  },
});

/**
 * Registers features on the module that declares them and builds their branches there once,
 * when the application starts. A token branch names a provider of this module; a generator
 * branch reads this module's providers. Resolve a feature anywhere the module's services reach
 * with `yield* featureKey(MyFeature)`.
 *
 * @example
 * @Module()
 * @UseLayer(CheckoutV1)
 * @UseFeatures({ features: [Checkout, FastRefunds] })
 * class PaymentModule {}
 */
export function UseFeatures(statics: UseFeaturesStatics): (target: ModuleClass) => void {
  return useFeatures(statics);
}
