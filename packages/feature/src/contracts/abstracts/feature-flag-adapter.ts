import type { InvocationResult } from "@efkit/core/contracts";
import type { FeatureSubject } from "../../types/feature.js";

/** The flag service an application evaluates its features with; one serves the whole application. */
export abstract class FeatureFlagAdapter {
  /**
   * Decides the branch of `key` for `subject`: a string, a number or a boolean names the branch
   * of that value. A failure or any other value selects the feature's default.
   */
  abstract evaluate(key: string, subject: FeatureSubject): InvocationResult<unknown>;
}
