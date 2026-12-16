import type { SourceEdit, SyntaxNode } from "../syntax/index.js";
import { pruneImports, walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";
import { importedFrom } from "./imported-from.js";

/**
 * The browser builds a module graph for the pages and never serves one, so a decorator imported
 * from a server-only module, such as `@UseHttp`, has nothing to do there. Removes each of them and
 * the imports only they used, so the server's handlers and what they import leave the bundle.
 * `isServerOnly` says which import specifiers are server-only. Returns `undefined` when the file
 * has no such decorator.
 */
export function stripServerDecorators(
  source: string,
  program: SyntaxNode,
  isServerOnly: (specifier: string) => boolean,
): string | undefined {
  const names = importedFrom(program);
  const removed: SyntaxNode[] = [];
  walk(program, (node) => {
    if (node.type !== "Decorator") {
      return;
    }
    const origin = names.get(decoratorName(node.expression) ?? "");
    if (origin !== undefined && isServerOnly(origin)) {
      removed.push(node);
    }
    return false;
  });
  if (removed.length === 0) {
    return undefined;
  }
  const edits: SourceEdit[] = [
    ...removed.map((node) => ({ start: node.start, end: node.end, text: "" })),
    ...pruneImports(program, removed),
  ];
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  return code;
}
