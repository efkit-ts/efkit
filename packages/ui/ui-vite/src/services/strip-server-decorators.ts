import type { SourceEdit, SyntaxNode } from "../syntax/index.js";
import { pruneImports, walk } from "../syntax/index.js";

/** The name a decorator calls, `Get` for `@Get("/")` and `Http` for `@Http.get("/")`. */
function rootName(expression: SyntaxNode): string | undefined {
  let node: SyntaxNode | undefined = expression;
  while (node) {
    if (node.type === "Identifier") {
      return node.name;
    }
    node =
      node.type === "CallExpression"
        ? node.callee
        : node.type === "MemberExpression"
          ? node.object
          : undefined;
  }
  return undefined;
}

/** The local names each import brings, by the module it comes from. */
function importedFrom(program: SyntaxNode): Map<string, string> {
  const sources = new Map<string, string>();
  for (const statement of program.body as SyntaxNode[]) {
    if (statement.type === "ImportDeclaration" && statement.importKind !== "type") {
      for (const specifier of statement.specifiers as SyntaxNode[]) {
        sources.set(specifier.local.name, statement.source.value);
      }
    }
  }
  return sources;
}

const isServerOnly = (source: string | undefined, packages: readonly string[]) =>
  source !== undefined && packages.some((name) => source === name || source.startsWith(`${name}/`));

/**
 * The browser builds a module graph for the pages and never serves one, so a decorator from a
 * server-only package, such as `@UseHttp`, has nothing to do there. Removes each of them and the
 * imports only they used, so the server's handlers and what they import leave the bundle.
 * Returns `undefined` when the file has none.
 */
export function stripServerDecorators(
  source: string,
  program: SyntaxNode,
  serverOnly: readonly string[],
): string | undefined {
  const names = importedFrom(program);
  const removed: SyntaxNode[] = [];
  walk(program, (node) => {
    if (
      node.type === "Decorator" &&
      isServerOnly(names.get(rootName(node.expression) ?? ""), serverOnly)
    ) {
      removed.push(node);
      return false;
    }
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
