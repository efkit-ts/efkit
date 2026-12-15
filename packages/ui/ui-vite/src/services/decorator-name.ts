import type { SyntaxNode } from "../syntax/index.js";

/** The name a decorator calls, `Get` for `@Get("/")` and `Http` for `@Http.get("/")`. */
export function decoratorName(expression: SyntaxNode): string | undefined {
  let node: SyntaxNode | undefined = expression;
  while (node) {
    if (node.type === "Identifier") {
      return node.name;
    }
    node =
      node.type === "CallExpression"
        ? node.callee
        : node.type === "MemberExpression"
          ? node.object
          : undefined;
  }
  return undefined;
}
