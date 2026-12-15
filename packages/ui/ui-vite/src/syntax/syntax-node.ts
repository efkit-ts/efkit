/** A node of the AST that `ripple/compiler` parses: ESTree, with JSX for the template. */
export interface SyntaxNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly [key: string]: any;
}

const skipped = new Set(["loc", "metadata", "range"]);

/** Visits a node and every node below it; `visit` returns `false` to leave a subtree alone. */
export function walk(
  node: unknown,
  visit: (node: SyntaxNode, parents: readonly SyntaxNode[]) => boolean | void,
  parents: readonly SyntaxNode[] = [],
): void {
  if (Array.isArray(node)) {
    for (const child of node) {
      walk(child, visit, parents);
    }
    return;
  }
  if (!node || typeof node !== "object" || typeof (node as SyntaxNode).type !== "string") {
    return;
  }
  const current = node as SyntaxNode;
  if (visit(current, parents) === false) {
    return;
  }
  const next = [...parents, current];
  for (const key of Object.keys(current)) {
    if (!skipped.has(key)) {
      walk(current[key], visit, next);
    }
  }
}
