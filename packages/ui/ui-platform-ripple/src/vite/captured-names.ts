import type { InlineActionSite } from "./inline-action-sites.js";
import type { SyntaxNode } from "./syntax-node.js";
import { patternNames } from "./pattern-names.js";
import { references } from "./references.js";
import { statementNames } from "./statement-names.js";
import { walk } from "./syntax-node.js";

/** What the function declares itself, wherever it nests: its own names shadow the component's. */
function localNames(site: SyntaxNode): Set<string> {
  const names = new Set<string>();
  walk(site, (node) => {
    for (const parameter of (node.params as SyntaxNode[] | undefined) ?? []) {
      patternNames(parameter).forEach((name) => names.add(name));
    }
    statementNames(node).forEach((name) => names.add(name));
    if (node.type === "CatchClause") {
      patternNames(node.param).forEach((name) => names.add(name));
    }
    if (node.type === "FunctionExpression" && node.id) {
      names.add(node.id.name);
    }
  });
  return names;
}

/** The names each enclosing function scope declares, from the outermost function in. */
function enclosingNames({ parents }: InlineActionSite): Set<string> {
  const names = new Set<string>();
  let inside = false;
  for (const parent of parents) {
    if (Array.isArray(parent.params)) {
      inside = true;
      parent.params.forEach((parameter: SyntaxNode) =>
        patternNames(parameter).forEach((name) => names.add(name)),
      );
    }
    if (!inside) {
      continue;
    }
    const statements = Array.isArray(parent.body) ? parent.body : (parent.body?.body ?? []);
    for (const statement of statements as SyntaxNode[]) {
      statementNames(statement).forEach((name) => names.add(name));
    }
    if (
      /^For(?:In|Of)?Statement$/.test(parent.type) &&
      parent.left?.type === "VariableDeclaration"
    ) {
      statementNames(parent.left).forEach((name) => names.add(name));
    }
  }
  return names;
}

/**
 * The variables of the enclosing component or functions that the body reads. They live in the
 * browser, so the body, which runs on the server, cannot reach them: it takes them as arguments.
 */
export function capturedNames(site: InlineActionSite): string[] {
  const local = localNames(site.node);
  const outer = enclosingNames(site);
  return [...references(site.node)].filter((name) => outer.has(name) && !local.has(name));
}
