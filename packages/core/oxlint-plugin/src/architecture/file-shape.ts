import type { ESTree } from "@oxlint/plugins";

function isTypeDeclaration(node: ESTree.Node | null | undefined): boolean {
  return node?.type === "TSInterfaceDeclaration" || node?.type === "TSTypeAliasDeclaration";
}

export const fileShape = {
  /** Re-export barrel, optionally allowing type-only declarations beside re-exports. */
  barrel(program: ESTree.Program, allowTypeDeclarations = false): boolean {
    return (
      program.body.length > 0 &&
      program.body.every((statement) => {
        if (statement.type !== "ExportNamedDeclaration") {
          return false;
        }
        if (statement.source !== null) {
          return true;
        }
        return (
          allowTypeDeclarations &&
          (statement.exportKind === "type" || isTypeDeclaration(statement.declaration))
        );
      })
    );
  },

  /** File containing only type declarations and type-only imports/exports. */
  typeOnly(program: ESTree.Program, includeDeclare = false): boolean {
    return program.body.every((statement) => {
      if (statement.type === "ImportDeclaration") {
        return statement.importKind === "type";
      }
      if (isTypeDeclaration(statement)) {
        return true;
      }
      if (statement.type === "VariableDeclaration") {
        return includeDeclare && statement.declare;
      }
      if (statement.type === "ExportAllDeclaration") {
        return statement.exportKind === "type";
      }
      if (statement.type === "ExportDefaultDeclaration") {
        return statement.declaration.type === "TSInterfaceDeclaration";
      }
      if (statement.type !== "ExportNamedDeclaration") {
        return false;
      }
      return (
        statement.exportKind === "type" ||
        statement.declaration?.type === "TSInterfaceDeclaration" ||
        statement.declaration?.type === "TSTypeAliasDeclaration"
      );
    });
  },

  /** Syntactically non-executable declaration data. */
  data(value: unknown): boolean {
    if (!value || typeof value !== "object") {
      return true;
    }
    if (Array.isArray(value)) {
      return value.every((item) => fileShape.data(item));
    }
    const type: unknown = Reflect.get(value, "type");
    if (
      type === "CallExpression" ||
      type === "NewExpression" ||
      type === "ArrowFunctionExpression" ||
      type === "FunctionExpression" ||
      type === "FunctionDeclaration" ||
      type === "AssignmentExpression" ||
      type === "UpdateExpression" ||
      type === "AwaitExpression" ||
      type === "ImportExpression" ||
      type === "TaggedTemplateExpression" ||
      type === "Decorator"
    ) {
      return false;
    }
    return Object.entries(value).every(([key, child]) =>
      key === "parent" || key === "loc" || key === "range" ? true : fileShape.data(child),
    );
  },
};
