import type { SyntaxNode } from "@efkit/vite/syntax";
import { walk } from "@efkit/vite/syntax";
import { patternNames } from "./pattern-names.js";

/** Every name a function's body declares or takes anywhere: variables, parameters, classes, catches. */
export function declaredIn(body: SyntaxNode): Set<string> {
  const names = new Set<string>();
  walk(body, (node) => {
    switch (node.type) {
      case "VariableDeclarator":
        patternNames(node.id).forEach((name) => names.add(name));
        break;
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        node.params?.forEach((param: SyntaxNode) =>
          patternNames(param).forEach((name) => names.add(name)),
        );
        if (node.id) {
          names.add(node.id.name);
        }
        break;
      case "ClassDeclaration":
        if (node.id) {
          names.add(node.id.name);
        }
        break;
      case "CatchClause":
        patternNames(node.param).forEach((name) => names.add(name));
        break;
    }
  });
  return names;
}
