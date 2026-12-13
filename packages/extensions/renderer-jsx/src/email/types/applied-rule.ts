import type { Rule } from "postcss";

/** A rule matched on an element, at its cascade position: layer, specificity, then source order. */
export interface AppliedRule {
  readonly rank: readonly number[];
  readonly rule: Rule;
}
