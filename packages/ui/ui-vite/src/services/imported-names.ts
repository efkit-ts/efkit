import type { SyntaxNode } from "../syntax/index.js";

/** The module and exported name behind each named import, by its local name; type-only imports are left out. */
export function importedNames(
  program: SyntaxNode,
): Map<string, { readonly source: string; readonly name: string }> {
  const imported = new Map<string, { source: string; name: string }>();
  for (const statement of program.body as SyntaxNode[]) {
    if (statement.type === "ImportDeclaration" && statement.importKind !== "type") {
      for (const specifier of statement.specifiers as SyntaxNode[]) {
        if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") {
          imported.set(specifier.local.name, {
            source: statement.source.value,
            name: specifier.imported.name ?? specifier.imported.value,
          });
        }
      }
    }
  }
  return imported;
}
