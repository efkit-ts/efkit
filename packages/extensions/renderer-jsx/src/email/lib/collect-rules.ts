import type { Document, Element } from "domhandler";
import type { Root, Rule } from "postcss";
import type { AppliedRule } from "../types/applied-rule.js";
import { compareRanks } from "./compare-ranks.js";
import { ruleRank } from "./rule-rank.js";
import { matching } from "./select.js";
import { staticSpecificity } from "./static-specificity.js";

export interface CollectedRules {
  readonly patches: Map<Element, AppliedRule[]>;
  readonly inlined: Set<Rule>;
}

/** Matches each unconditional rule of the sheet on the elements it selects. */
export function collectRules(sheet: Root, document: Document): CollectedRules {
  const layers: string[] = [];
  sheet.walkAtRules("layer", (rule) => {
    const name = rule.params.split(/[.,\s]/)[0];
    if (rule.nodes?.length && name && !layers.includes(name)) {
      layers.push(name);
    }
  });
  const patches = new Map<Element, AppliedRule[]>();
  const inlined = new Set<Rule>();
  let order = 0;
  sheet.walkRules((rule) => {
    const layer = ruleRank(rule, layers);
    if (layer === undefined) {
      return;
    }
    const selectors = rule.selectors.flatMap((selector) => {
      const specificity = staticSpecificity(selector);
      return specificity ? [{ selector, specificity }] : [];
    });
    if (selectors.length !== rule.selectors.length) {
      return;
    }
    inlined.add(rule);
    order++;
    const ranks = new Map<Element, number[]>();
    for (const { selector, specificity } of selectors) {
      const rank = [layer, ...specificity, order];
      for (const element of matching(selector, document)) {
        const seen = ranks.get(element);
        if (seen === undefined || compareRanks(rank, seen) > 0) {
          ranks.set(element, rank);
        }
      }
    }
    for (const [element, rank] of ranks) {
      patches.set(element, [...(patches.get(element) ?? []), { rank, rule }]);
    }
  });
  return { patches, inlined };
}
