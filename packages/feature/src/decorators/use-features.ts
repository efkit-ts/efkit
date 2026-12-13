import { UseLayer } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { UseFeaturesOptions } from "../types/feature.js";
import { featurePlans } from "../runtime/feature-plans.js";
import { featureProviders } from "../services/feature-reader.js";

function check({ features }: UseFeaturesOptions): UseFeaturesOptions {
  if (!Array.isArray(features)) {
    throw new TypeError("UseFeatures requires an array of features");
  }
  const seen = new Set<symbol>();
  for (const feature of features) {
    if (!featurePlans(feature)) {
      throw new TypeError(
        `${String(feature)} is not a feature: declare it with Feature.enable or Feature.variant`,
      );
    }
    if (seen.has(feature)) {
      throw new TypeError(`UseFeatures lists ${String(feature)} twice`);
    }
    seen.add(feature);
  }
  return { features: [...features] };
}

/**
 * Registers features on their module and builds their branches there, once, when the
 * application starts. A token branch names a provider of this module; a generator branch reads
 * this module's providers. Resolve a feature anywhere the module's services reach with
 * `yield* featureKey(MyFeature)`.
 *
 * @example
 * @Module()
 * @UseLayer(CheckoutV1)
 * @UseFeatures({ features: [Checkout, FastRefunds] })
 * class PaymentModule {}
 */
export const UseFeatures = createDecorator<UseFeaturesOptions, undefined>({
  name: "UseFeatures",
  input: "options-first",
  check,
  decorate: (options) => {
    if (!options.known) {
      throw new TypeError(
        "UseFeatures takes plain options: it declares its providers when it is decorated",
      );
    }
    return options.known.value.features.flatMap((feature) =>
      featureProviders(featurePlans(feature)!).map((provider) => UseLayer(provider)),
    );
  },
});
