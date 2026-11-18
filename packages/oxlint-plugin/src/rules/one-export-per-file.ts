import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

interface Binding {
  readonly name: string;
  readonly node: ESTree.Node;
}

function bindings(pattern: ESTree.BindingPattern | ESTree.BindingRestElement): Binding[] {
  switch (pattern.type) {
    case "Identifier":
      return [{ name: pattern.name, node: pattern }];
    case "RestElement":
      return bindings(pattern.argument);
    case "AssignmentPattern":
      return bindings(pattern.left);
    case "ObjectPattern":
      return pattern.properties.flatMap((property) =>
        bindings(property.type === "Property" ? property.value : property),
      );
    case "ArrayPattern":
      return pattern.elements.flatMap((element) => (element ? bindings(element) : []));
  }
}

function declaredBindings(node: ESTree.Node): Binding[] {
  if (node.type === "VariableDeclaration") {
    return node.declarations.flatMap((declaration) => bindings(declaration.id));
  }
  if ("id" in node && node.id?.type === "Identifier") {
    return [{ name: node.id.name, node: node.id }];
  }
  return [];
}

function exportName(node: ESTree.ModuleExportName): string {
  return node.type === "Identifier" ? node.name : node.value;
}

function isTypeDeclaration(
  node: ESTree.Node,
): node is ESTree.TSTypeAliasDeclaration | ESTree.TSInterfaceDeclaration {
  return node.type === "TSTypeAliasDeclaration" || node.type === "TSInterfaceDeclaration";
}

function collectDeclarationNames(
  declaration: ESTree.Node,
  typeNames: Set<string>,
  valueNames: Set<string>,
) {
  if (isTypeDeclaration(declaration)) {
    typeNames.add(declaration.id.name);
  } else if (declaration.type === "ImportDeclaration") {
    for (const specifier of declaration.specifiers) {
      const typeOnly =
        declaration.importKind === "type" ||
        (specifier.type === "ImportSpecifier" && specifier.importKind === "type");
      (typeOnly ? typeNames : valueNames).add(specifier.local.name);
    }
  } else if (
    declaration.type === "TSImportEqualsDeclaration" &&
    declaration.importKind === "type"
  ) {
    typeNames.add(declaration.id.name);
  } else {
    for (const binding of declaredBindings(declaration)) {
      valueNames.add(binding.name);
    }
  }
}

function collectNames(program: ESTree.Program) {
  const typeNames = new Set<string>();
  const valueNames = new Set<string>();
  for (const statement of program.body) {
    const declaration =
      statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
        ? statement.declaration
        : statement;
    if (declaration) {
      collectDeclarationNames(declaration, typeNames, valueNames);
    }
  }
  return (name: string) => typeNames.has(name) && !valueNames.has(name);
}

function isBarrelStatement(
  statement: ESTree.Program["body"][number],
  typeOnly: (name: string) => boolean,
): boolean {
  if (isTypeDeclaration(statement) || statement.type === "EmptyStatement") {
    return true;
  }
  if (statement.type === "ImportDeclaration") {
    return (
      statement.importKind === "type" ||
      (statement.specifiers.length > 0 &&
        statement.specifiers.every(
          (specifier) => specifier.type === "ImportSpecifier" && specifier.importKind === "type",
        ))
    );
  }
  if (statement.type === "ExportAllDeclaration") {
    return statement.exportKind === "type" || statement.exported !== null;
  }
  if (statement.type !== "ExportNamedDeclaration") {
    return false;
  }
  return (
    statement.exportKind === "type" ||
    statement.source !== null ||
    (statement.declaration !== null && isTypeDeclaration(statement.declaration)) ||
    (statement.declaration === null &&
      statement.specifiers.every(
        (specifier) => specifier.exportKind === "type" || typeOnly(exportName(specifier.local)),
      ))
  );
}

function addExport(exported: Map<string, ESTree.Node>, name: string, node: ESTree.Node) {
  if (!exported.has(name)) {
    exported.set(name, node);
  }
}

function collectNamedExports(
  statement: ESTree.ExportNamedDeclaration,
  exported: Map<string, ESTree.Node>,
  typeOnly: (name: string) => boolean,
) {
  if (statement.exportKind === "type") {
    return;
  }
  if (statement.declaration) {
    if (isTypeDeclaration(statement.declaration)) {
      return;
    }
    for (const binding of declaredBindings(statement.declaration)) {
      addExport(exported, binding.name, binding.node);
    }
  }
  for (const specifier of statement.specifiers) {
    if (specifier.exportKind === "type") {
      continue;
    }
    if (!statement.source && typeOnly(exportName(specifier.local))) {
      continue;
    }
    const name = exportName(specifier.exported);
    addExport(exported, name, specifier.exported);
  }
}

function collectDefaultExport(
  statement: ESTree.ExportDefaultDeclaration,
  exported: Map<string, ESTree.Node>,
  typeOnly: (name: string) => boolean,
) {
  const declaration = statement.declaration;
  if (declaration.type === "TSInterfaceDeclaration") {
    return;
  }
  if (declaration.type === "Identifier" && typeOnly(declaration.name)) {
    return;
  }
  exported.set("default", statement);
}

export default defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description: "Allow at most one value export per file, excluding type and interface exports.",
    },
    schema: [
      {
        type: "object",
        properties: { allowBarrelFiles: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      multipleValueExports:
        "Only one value export is allowed per file. Move '{{name}}' to another file; type and interface exports do not count.",
      wildcardExport:
        "Use named exports instead of export * so the single value export can be verified.",
    },
  },
  createOnce(context) {
    const collectExports = (program: ESTree.Program, typeOnly: (name: string) => boolean) => {
      const exported = new Map<string, ESTree.Node>();
      for (const statement of program.body) {
        switch (statement.type) {
          case "ExportNamedDeclaration":
            collectNamedExports(statement, exported, typeOnly);
            break;
          case "ExportDefaultDeclaration":
            collectDefaultExport(statement, exported, typeOnly);
            break;
          case "ExportAllDeclaration":
            if (statement.exportKind === "type") {
              break;
            }
            if (statement.exported) {
              addExport(exported, exportName(statement.exported), statement.exported);
            } else {
              context.report({ node: statement, messageId: "wildcardExport" });
            }
            break;
          case "TSExportAssignment":
            exported.set("export=", statement);
            break;
        }
      }
      return exported;
    };
    return {
      Program(program) {
        const typeOnly = collectNames(program);
        const options = context.options[0];
        const allowBarrelFiles =
          typeof options === "object" &&
          options !== null &&
          !Array.isArray(options) &&
          options.allowBarrelFiles === true;
        if (
          allowBarrelFiles &&
          program.body.every((statement) => isBarrelStatement(statement, typeOnly))
        ) {
          return;
        }
        const exported = collectExports(program, typeOnly);
        for (const [name, node] of [...exported].slice(1)) {
          context.report({ node, messageId: "multipleValueExports", data: { name } });
        }
      },
    };
  },
});
