import type { SyntaxNode } from "@efkit/vite/syntax";
import { walk } from "@efkit/vite/syntax";

const functions = new Set(["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration"]);

const startsWithDirective = (node: SyntaxNode): boolean => {
  const first = node.body?.type === "BlockStatement" ? node.body.body[0] : node.body?.body?.[0];
  return first?.type === "ExpressionStatement" && first.directive === "use server";
};

export interface InlineActionSite {
  readonly node: SyntaxNode;
  /** The nodes from the program down to the site. */
  readonly parents: readonly SyntaxNode[];
}

/** The functions in a component file whose body starts with `"use server"`, outermost only. */
export function inlineActionSites(program: SyntaxNode): InlineActionSite[] {
  const sites: InlineActionSite[] = [];
  walk(program, (node, parents) => {
    if (!functions.has(node.type) || !startsWithDirective(node)) {
      return;
    }
    sites.push({ node, parents });
    return false;
  });
  return sites;
}
