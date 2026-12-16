import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { importedFrom } from "./imported-from.js";

const keyName = (property: SyntaxNode): string | undefined =>
  property.key?.type === "Identifier" ? property.key.name : property.key?.value;

/** The value of the `routes` property of each `@UseUi({ routes })` in a module. */
export function routesOptions(program: SyntaxNode): SyntaxNode[] {
  const sources = importedFrom(program);
  const found: SyntaxNode[] = [];
  walk(program, (node) => {
    if (
      node.type !== "CallExpression" ||
      node.callee?.type !== "Identifier" ||
      node.callee.name !== "UseUi" ||
      sources.get("UseUi") !== "@efkit/ui-platform"
    ) {
      return;
    }
    const options = node.arguments?.[0] as SyntaxNode | undefined;
    if (options?.type !== "ObjectExpression") {
      return false;
    }
    const routes = (options.properties as SyntaxNode[]).find(
      (property) => property.type === "Property" && keyName(property) === "routes",
    );
    if (routes?.value) {
      found.push(routes.value as SyntaxNode);
    }
    return false;
  });
  return found;
}
