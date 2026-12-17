import type { SyntaxNode } from "../syntax/index.js";
import { patternNames } from "../syntax/index.js";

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
