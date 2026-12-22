import type { SyntaxNode } from "./syntax-node.js";
import { walk } from "./syntax-node.js";

/** Whether an identifier only names a property or a label, and so reads no binding. */
function namesNoBinding(node: SyntaxNode, parent: SyntaxNode | undefined): boolean {
  if (!parent) {
    return false;
  }
  switch (parent.type) {
    case "MemberExpression":
      return parent.property === node && !parent.computed;
    case "Property":
    case "PropertyDefinition":
    case "MethodDefinition":
      return parent.key === node && !parent.computed && !parent.shorthand;
    case "LabeledStatement":
    case "BreakStatement":
    case "ContinueStatement":
      return parent.label === node;
    default:
      return false;
  }
}

/** The identifiers a subtree reads, template tags included. */
export function references(
  root: SyntaxNode,
  exclude: (node: SyntaxNode) => boolean = () => false,
): Set<string> {
  const names = new Set<string>();
  walk(root, (node, parents) => {
    if (exclude(node)) {
      return false;
    }
    if (
      node.type === "JSXIdentifier" ||
      (node.type === "Identifier" && !namesNoBinding(node, parents.at(-1)))
    ) {
      names.add(node.name);
    }
  });
  return names;
}
