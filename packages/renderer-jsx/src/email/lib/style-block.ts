import type { AtRule, Root } from "postcss";
import { resolveVar } from "./resolve-var.js";

type Scope = ReadonlyMap<string, string>;

/** The CSS that stays in the document: conditional rules, keyframes and anything else that cannot move into an attribute. */
export function styleBlock(sheet: Root, registered: Scope): string {
  sheet.walkComments((comment) => {
    comment.remove();
  });
  const layers: AtRule[] = [];
  sheet.walkAtRules("layer", (rule) => {
    layers.push(rule);
  });
  for (const layer of layers) {
    layer.replaceWith(layer.nodes ?? []);
  }
  // Mail clients that read a style element do not act on `@supports`; its base declarations stay.
  sheet.walkAtRules("supports", (rule) => {
    rule.remove();
  });
  sheet.walkRules((rule) => {
    const local = new Map<string, string>();
    for (const node of rule.nodes) {
      if (node.type === "decl" && node.prop.startsWith("--")) {
        local.set(node.prop, resolveVar(node.value, [local, registered]));
      }
    }
    const custom = rule.nodes.filter((node) => node.type === "decl" && node.prop.startsWith("--"));
    if (custom.length === rule.nodes.length) {
      rule.remove();
      return;
    }
    for (const node of custom) {
      node.remove();
    }
    rule.walkDecls((decl) => {
      decl.value = resolveVar(decl.value, [local, registered]);
    });
  });
  let removed = true;
  while (removed) {
    removed = false;
    sheet.walkAtRules((rule) => {
      if (!rule.nodes?.length) {
        rule.remove();
        removed = true;
      }
    });
  }
  return sheet.nodes.length > 0 ? sheet.toString() : "";
}
