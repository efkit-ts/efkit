import type { SyntaxNode } from "../syntax/index.js";

/** The name a decorator calls, `Get` for `@Get("/")` and `Http` for `@Http.get("/")`. */
export function decoratorName(expression: SyntaxNode): string | undefined {
  let node: SyntaxNode | undefined = expression;
  while (node) {
    if (node.type === "Identifier") {
      return node.name;
    }
    if (node.type === "CallExpression") {
      node = node.callee;
    } else if (node.type === "MemberExpression") {
      node = node.object;
    } else {
      node = undefined;
    }
  }
  return undefined;
}
