import type { ESTree } from "@oxlint/plugins";
import type { DeclarationKind } from "../types/policy.js";

function executable(value: unknown): boolean {
  if (!value || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(executable);
  }
  const type: unknown = Reflect.get(value, "type");
  if (
    typeof type === "string" &&
    [
      "CallExpression",
      "NewExpression",
      "ArrowFunctionExpression",
      "FunctionExpression",
      "FunctionDeclaration",
      "AssignmentExpression",
      "UpdateExpression",
      "AwaitExpression",
      "ImportExpression",
      "TaggedTemplateExpression",
      "Decorator",
      "StaticBlock",
      "MethodDefinition",
    ].includes(type)
  ) {
    return true;
  }
  return Object.entries(value).some(
    ([key, child]) => key !== "parent" && key !== "loc" && key !== "range" && executable(child),
  );
}

function kind(node: ESTree.Node): DeclarationKind | undefined {
  switch (node.type) {
    case "TSInterfaceDeclaration":
    case "TSTypeAliasDeclaration":
      return "type";
    case "VariableDeclaration":
      if (node.declare && node.declarations.every(({ init }) => !init)) {
        return "type";
      }
      return node.kind === "const" ? "const" : undefined;
    case "TSEnumDeclaration":
      return "enum";
    case "ClassDeclaration":
      return Reflect.get(node, "abstract") === true ? "abstract" : "class";
    case "FunctionDeclaration":
      return "function";
    default:
      return undefined;
  }
}

export function inspectProgram(program: ESTree.Program) {
  const declarations = program.body.flatMap((statement) => {
    if (statement.type === "ImportDeclaration" || statement.type === "ExportAllDeclaration") {
      return [];
    }
    const node =
      statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
        ? statement.declaration
        : statement;
    return node ? [{ node, kind: kind(node), executable: executable(node) }] : [];
  });
  const barrel =
    program.body.length > 0 &&
    program.body.every(
      (statement) => statement.type === "ExportNamedDeclaration" && statement.source !== null,
    );
  const valueImports = program.body.filter(
    (statement) =>
      (statement.type === "ImportDeclaration" &&
        statement.importKind !== "type" &&
        (statement.specifiers.length === 0 ||
          statement.specifiers.some(
            (specifier) => specifier.type !== "ImportSpecifier" || specifier.importKind !== "type",
          ))) ||
      (statement.type === "ExportAllDeclaration" && statement.exportKind !== "type") ||
      (statement.type === "ExportNamedDeclaration" &&
        statement.source &&
        statement.exportKind !== "type" &&
        statement.specifiers.some((specifier) => specifier.exportKind !== "type")) ||
      statement.type === "TSImportEqualsDeclaration",
  );
  return { declarations, barrel, valueImports };
}
