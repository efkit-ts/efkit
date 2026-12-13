export { FeatureFlagsModule } from "./feature-flags.module.js";
export { Feature } from "./services/feature.js";
export { databaseFeatureFlags } from "./services/database-feature-flags.js";
export { UseFeatures } from "./decorators/use-features.js";
export { UseFeatureFlags } from "./decorators/use-feature-flags.js";
export { FeatureFlagAdapter } from "./contracts/abstracts/feature-flag-adapter.js";
export { serviceKey as featureKey } from "@efkit/core";
export type { DatabaseFeatureFlagsOptions } from "./services/database-feature-flags.js";
export type {
  FeatureBranch,
  FeatureBranchValue,
  FeatureOptions,
  FeatureSubject,
  FeatureVariants,
  FeatureFlagLoader,
  FeatureFlagRow,
  UseFeatureFlagsOptions,
  UseFeaturesOptions,
} from "./types/feature.js";
