import type { Node } from "tsrs/ast";

/** A node's children in source order, so awaited visits keep that order. */
export function children(node: Node): Node[] {
  const result: Node[] = [];
  node.forEachChild((child) => {
    result.push(child);
  });
  return result;
}
