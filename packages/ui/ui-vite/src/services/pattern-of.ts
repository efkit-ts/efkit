import type { SyntaxNode } from "../syntax/index.js";

/** The pattern of a `/regex/` literal or a `new RegExp("…", "…")` with literal arguments. */
export function patternOf(node: SyntaxNode): RegExp | undefined {
  if (node.type === "Literal" && node.regex) {
    return new RegExp(node.regex.pattern, node.regex.flags);
  }
  if (node.type === "NewExpression" && node.callee?.name === "RegExp") {
    const [pattern, flags] = node.arguments as SyntaxNode[];
    if (pattern?.type === "Literal" && typeof pattern.value === "string") {
      return new RegExp(pattern.value, typeof flags?.value === "string" ? flags.value : undefined);
    }
  }
  return undefined;
}
