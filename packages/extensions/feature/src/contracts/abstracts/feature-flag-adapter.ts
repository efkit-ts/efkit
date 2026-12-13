import type { InvocationResult } from "@efkit/core/contracts";
import type { FeatureSubject } from "../../types/feature.js";

/** The flag service an application evaluates its features with. One serves the whole application. */
export abstract class FeatureFlagAdapter {
  /**
   * The value the flag service holds for `key` for `subject`: a boolean for a switch, a branch
   * name for a variant. It may answer a value, a Promise, an Effect or a generator.
   */
  abstract evaluate(key: string, subject: FeatureSubject): InvocationResult<unknown>;
}
