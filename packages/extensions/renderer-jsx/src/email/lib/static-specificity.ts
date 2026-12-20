import { parse } from "css-what";
import type { Specificity } from "../types/specificity.js";

const traversals = new Set(["adjacent", "child", "descendant", "sibling"]);

/** The specificity of a selector that matches without state, or undefined when it needs a pseudo-class or element. */
export function staticSpecificity(selector: string): Specificity | undefined {
  const [tokens] = parse(selector);
  if (!tokens) {
    return undefined;
  }
  let ids = 0;
  let classes = 0;
  let tags = 0;
  for (const token of tokens) {
    if (token.type === "attribute") {
      if (token.name === "id" && token.action === "equals") {
        ids++;
      } else {
        classes++;
      }
    } else if (token.type === "tag") {
      tags++;
    } else if (token.type !== "universal" && !traversals.has(token.type)) {
      return undefined;
    }
  }
  return [ids, classes, tags];
}
