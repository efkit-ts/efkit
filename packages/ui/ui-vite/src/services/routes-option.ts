import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { importedFrom } from "./imported-from.js";

const keyName = (property: SyntaxNode): string | undefined =>
  property.key?.type === "Identifier" ? property.key.name : property.key?.value;

/** The `routes` of a `@UseUi(prefix, { routes })`, and its prefix when it is a string literal. */
export interface UiRoutes {
  readonly routes: SyntaxNode;
  readonly prefix: string | undefined;
}

/** The `routes` property of the options of each `@UseUi(prefix, { routes })` in a module. */
export function routesOptions(program: SyntaxNode): UiRoutes[] {
  const sources = importedFrom(program);
  const found: UiRoutes[] = [];
  walk(program, (node) => {
    if (
      node.type !== "CallExpression" ||
      node.callee?.type !== "Identifier" ||
      node.callee.name !== "UseUi" ||
      sources.get("UseUi") !== "@efkit/ui-platform"
    ) {
      return;
    }
    const [prefix, options] = (node.arguments ?? []) as (SyntaxNode | undefined)[];
    if (options?.type !== "ObjectExpression") {
      return false;
    }
    const routes = (options.properties as SyntaxNode[]).find(
      (property) => property.type === "Property" && keyName(property) === "routes",
    );
    if (routes?.value) {
      found.push({
        routes: routes.value as SyntaxNode,
        prefix:
          prefix?.type === "Literal" && typeof prefix.value === "string" ? prefix.value : undefined,
      });
    }
    return false;
  });
  return found;
}
