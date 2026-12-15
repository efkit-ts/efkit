import type { SyntaxNode } from "../syntax/index.js";

/** The module each imported name comes from, by its local name; type-only imports are left out. */
export function importedFrom(program: SyntaxNode): Map<string, string> {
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
