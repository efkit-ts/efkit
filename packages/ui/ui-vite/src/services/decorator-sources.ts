import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";
import { importedFrom } from "./imported-from.js";

/** The modules a file's decorators are imported from, once each. */
export function decoratorSources(program: SyntaxNode): string[] {
  const names = importedFrom(program);
  const sources = new Set<string>();
  walk(program, (node) => {
    if (node.type === "Decorator") {
      const source = names.get(decoratorName(node.expression) ?? "");
      if (source !== undefined) {
        sources.add(source);
      }
      return false;
    }
  });
  return [...sources];
}
