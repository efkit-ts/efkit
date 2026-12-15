import type { SyntaxNode } from "@efkit/vite/syntax";
import { patternNames } from "./pattern-names.js";

/** The names a statement declares in the scope that holds it. */
export function statementNames(statement: SyntaxNode): string[] {
  switch (statement.type) {
    case "VariableDeclaration":
      return statement.declarations.flatMap((declarator: SyntaxNode) =>
        patternNames(declarator.id),
      );
    case "FunctionDeclaration":
    case "ClassDeclaration":
      return statement.id ? [statement.id.name] : [];
    default:
      return [];
  }
}
