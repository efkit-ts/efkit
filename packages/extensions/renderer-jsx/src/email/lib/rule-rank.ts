import type { AnyNode, Rule } from "postcss";

/** The layer a rule sits in, or undefined when a condition such as a media query guards it. */
export function ruleRank(rule: Rule, layers: readonly string[]): number | undefined {
  let rank = layers.length;
  let node: AnyNode | undefined = rule.parent;
  for (; node; node = node.parent) {
    if (node.type !== "atrule") {
      continue;
    }
    if (node.name !== "layer") {
      return undefined;
    }
    rank = Math.max(0, layers.indexOf(node.params.split(/[.,\s]/)[0] ?? ""));
  }
  return rank;
}
