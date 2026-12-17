import type { SourceEdit, SyntaxNode } from "../syntax/index.js";
import { pruneImports, walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";
import { handlerMethods } from "./handler-methods.js";
import { importedFrom } from "./imported-from.js";

/** Where a node's text starts, counting the decorators written before it. */
const startOf = (node: SyntaxNode): number =>
  Math.min(node.start, ...((node.decorators ?? []) as SyntaxNode[]).map((d) => d.start));

/**
 * The browser builds a module graph for the pages and never serves one, so a decorator imported
 * from a server-only module, such as `@UseHttp`, has nothing to do there. Removes each of them and
 * the imports only they used, so the server's handlers and what they import leave the bundle. The
 * `handle()` of a page, layout, slot or action runs on the server only: it goes too, with what only
 * it imported. `isServerOnly` says which import specifiers are server-only, and `isHandler` which
 * decorator of which module marks a class whose `handle()` that is. Returns `undefined` when the
 * file has nothing to remove.
 */
export function stripServerDecorators(
  source: string,
  program: SyntaxNode,
  isServerOnly: (specifier: string) => boolean,
  isHandler: (specifier: string, name: string) => boolean = () => false,
): string | undefined {
  const names = importedFrom(program);
  const methods = handlerMethods(program, isHandler);
  const removed: SyntaxNode[] = [...methods];
  walk(program, (node) => {
    if (node.type !== "Decorator") {
      return;
    }
    const origin = names.get(decoratorName(node.expression) ?? "");
    const inside = methods.some(
      (method) => node.start >= startOf(method) && node.end <= method.end,
    );
    if (origin !== undefined && isServerOnly(origin) && !inside) {
      removed.push(node);
    }
    return false;
  });
  if (removed.length === 0) {
    return undefined;
  }
  const edits: SourceEdit[] = [
    ...removed.map((node) => ({ start: startOf(node), end: node.end, text: "" })),
    ...pruneImports(program, removed),
  ];
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  return code;
}
