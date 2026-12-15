import type { SourceEdit } from "./source-edit.js";
import type { SyntaxNode } from "./syntax-node.js";
import { references } from "./references.js";

const specifierText = (specifier: SyntaxNode): string => {
  const kind = specifier.importKind === "type" ? "type " : "";
  const imported = specifier.imported?.name ?? JSON.stringify(specifier.imported?.value);
  return specifier.imported && imported !== specifier.local.name
    ? `${kind}${imported} as ${specifier.local.name}`
    : `${kind}${specifier.local.name}`;
};

function statement(declaration: SyntaxNode, kept: readonly SyntaxNode[]): string {
  const defaults = kept.filter((specifier) => specifier.type === "ImportDefaultSpecifier");
  const spaces = kept.filter((specifier) => specifier.type === "ImportNamespaceSpecifier");
  const named = kept.filter((specifier) => specifier.type === "ImportSpecifier");
  const parts = [
    ...defaults.map((specifier) => specifier.local.name),
    ...spaces.map((specifier) => `* as ${specifier.local.name}`),
    ...(named.length > 0 ? [`{ ${named.map(specifierText).join(", ")} }`] : []),
  ];
  const kind = declaration.importKind === "type" ? "type " : "";
  return `import ${kind}${parts.join(", ")} from ${declaration.source.raw};`;
}

/**
 * Edits that remove the imports only the cut-out functions used, so the browser never loads the
 * server's modules. A name anything else reads, the template included, stays imported.
 */
export function pruneImports(program: SyntaxNode, cut: readonly SyntaxNode[]): SourceEdit[] {
  const used = references(
    program,
    (node) => node.type === "ImportDeclaration" || cut.includes(node),
  );
  const edits: SourceEdit[] = [];
  for (const declaration of program.body as SyntaxNode[]) {
    if (declaration.type !== "ImportDeclaration" || declaration.specifiers.length === 0) {
      continue;
    }
    const specifiers = declaration.specifiers as SyntaxNode[];
    const kept = specifiers.filter((specifier) => used.has(specifier.local.name));
    if (kept.length === specifiers.length) {
      continue;
    }
    edits.push({
      start: declaration.start,
      end: declaration.end,
      text: kept.length === 0 ? "" : statement(declaration, kept),
    });
  }
  return edits;
}
