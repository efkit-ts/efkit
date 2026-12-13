import type { FeatureSubject } from "@efkit/feature";
import { FeatureFlagAdapter } from "@efkit/feature";

export interface Evaluation {
  readonly key: string;
  readonly subject: FeatureSubject;
}

/** An adapter that records each evaluation and answers what the test sets. */
export class StandIn extends FeatureFlagAdapter {
  readonly evaluations: Evaluation[] = [];
  answer: unknown;

  constructor(answer: unknown = true) {
    super();
    this.answer = answer;
  }

  evaluate(key: string, subject: FeatureSubject) {
    this.evaluations.push({ key, subject });
    return typeof this.answer === "function" ? this.answer() : this.answer;
  }
}
