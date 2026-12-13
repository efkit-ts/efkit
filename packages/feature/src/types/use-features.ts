import type { TypedToken } from "@efkit/core/contracts";

/** The features a module registers, each a token `Feature` created. */
export interface UseFeaturesStatics {
  readonly features: readonly TypedToken<unknown>[];
}
