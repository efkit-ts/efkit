import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { createPathsMatcher, getTsconfig } from "get-tsconfig";
import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, resolve } from "node:path";
import type { Layout, Location } from "../types/architecture.js";
import { checkDependency } from "../architecture/check-dependency.js";
import { existingTarget } from "../architecture/existing-target.js";
import { locate } from "../architecture/locate.js";

interface PackageInfo {
  readonly name: string | undefined;
  readonly dependencies: readonly string[];
}

function packageInfo(filename: string): PackageInfo | undefined {
  const root = filename.replaceAll("\\", "/").split("/src/")[0];
  if (!root) {
    return;
  }
  let text: string;
  try {
    text = readFileSync(`${root}/package.json`, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object") {
    throw new Error(`Invalid package manifest: ${root}`);
  }
  const dependencies: string[] = [];
  for (const key of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    const record: unknown = Reflect.get(value, key);
    if (record && typeof record === "object") {
      dependencies.push(...Object.keys(record));
    }
  }
  const name: unknown = Reflect.get(value, "name");
  return { name: typeof name === "string" ? name : undefined, dependencies };
}

function strings(value: unknown): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error("Architecture import options must be arrays of strings");
  }
  return value;
}

function isBarrel(program: ESTree.Program): boolean {
  return (
    program.body.length > 0 &&
    program.body.every(
      (statement) =>
        statement.type === "ExportNamedDeclaration" &&
        (statement.source !== null ||
          statement.exportKind === "type" ||
          statement.declaration?.type === "TSInterfaceDeclaration" ||
          statement.declaration?.type === "TSTypeAliasDeclaration"),
    )
  );
}

function isTypeFile(program: ESTree.Program): boolean {
  return program.body.every((statement) => {
    if (statement.type === "ImportDeclaration") {
      return statement.importKind === "type";
    }
    if (
      statement.type === "TSInterfaceDeclaration" ||
      statement.type === "TSTypeAliasDeclaration"
    ) {
      return true;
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
}

function isData(value: unknown): boolean {
  if (!value || typeof value !== "object") {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isData);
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
    key === "parent" || key === "loc" || key === "range" ? true : isData(child),
  );
}

function isContractFile(program: ESTree.Program): boolean {
  return program.body.every((statement) => {
    if (statement.type === "ImportDeclaration") {
      return statement.importKind === "type" || statement.source.value.startsWith(".");
    }
    if (statement.type === "ExportAllDeclaration") {
      return statement.exportKind === "type" || statement.source.value.startsWith(".");
    }
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (!declaration) {
      return (
        statement.type === "ExportNamedDeclaration" &&
        (statement.exportKind === "type" ||
          !statement.source ||
          statement.source.value.startsWith("."))
      );
    }
    if (
      declaration.type === "TSInterfaceDeclaration" ||
      declaration.type === "TSTypeAliasDeclaration" ||
      declaration.type === "TSEnumDeclaration"
    ) {
      return isData(declaration);
    }
    if (declaration.type === "VariableDeclaration") {
      return declaration.kind === "const" && isData(declaration);
    }
    if (declaration.type === "ClassDeclaration" && Reflect.get(declaration, "abstract") === true) {
      return (
        !declaration.superClass &&
        isData(declaration) &&
        declaration.body.body.every(
          (member) =>
            member.type === "TSAbstractMethodDefinition" ||
            member.type === "TSAbstractPropertyDefinition",
        )
      );
    }
    return false;
  });
}

function validLocation(
  location: Location | undefined,
  layout: Layout,
  program: ESTree.Program,
): boolean {
  const validLayer =
    (layout === "app" && Boolean(location?.module)) ||
    (location?.layer &&
      (layout === "module" || location.layer === "lib" || location.layer === "infrastructure"));
  if (validLayer || location?.shared) {
    return true;
  }
  if (layout === "app" && (location?.path === "app.ts" || location?.path === "main.ts")) {
    return true;
  }
  if (!location) {
    return false;
  }
  const rootFile = !location.path.includes("/");
  const moduleIndex =
    location.module &&
    location.path ===
      `${location.moduleKind === "infrastructure" ? "infrastructure" : "modules"}/${location.module}/index.ts`;
  return Boolean((rootFile || moduleIndex) && isBarrel(program));
}

export default defineRule({
  meta: {
    type: "problem",
    schema: [
      {
        type: "object",
        properties: {
          allowedInnerImports: { type: "array", items: { type: "string" } },
          forbiddenPackages: { type: "array", items: { type: "string" } },
          layout: { enum: ["module", "app"] },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      layout:
        "Use the configured module or app layout; root source files must be explicit re-export barrels except app.ts and main.ts in an app.",
      typesOnly: "The interface folder is for TypeScript type and interface declarations only.",
      contractsOnly:
        "App contracts may contain only non-executable shared declarations and constants.",
      direction: "{{reason}}.",
      sourceBoundary: "{{reason}}.",
      privateImport: "{{reason}}.",
      selfImport: "{{reason}}.",
      undeclared: "{{reason}}.",
      forbidden: "{{reason}}.",
      moduleBoundary: "{{reason}}.",
      unverifiable: "{{reason}}.",
      dynamic:
        "Computed imports cannot be checked against architecture boundaries; use a static module specifier.",
    },
  },
  createOnce(context) {
    let active = false;
    let manifest: PackageInfo | undefined;
    let forbiddenPackages: readonly string[] = [];
    let layout: Layout = "module";
    let matchPaths: ReturnType<typeof createPathsMatcher> | undefined;
    const mappedViolation = (
      specifier: string,
      dependency: Parameters<typeof checkDependency>[0],
    ) => {
      if (!matchPaths) {
        return;
      }
      const source = locate(context.filename, layout);
      for (const candidate of matchPaths(specifier)) {
        if (locate(candidate, layout)?.root !== source?.root) {
          continue;
        }
        const mapped = existingTarget(context.filename, candidate, layout);
        if (!mapped) {
          continue;
        }
        const violation = checkDependency({ ...dependency, target: mapped });
        if (violation) {
          return violation;
        }
      }
    };
    const check = (node: ESTree.Node, specifier: string) => {
      if (!active) {
        return;
      }
      const target = specifier.startsWith(".")
        ? resolve(dirname(context.filename), specifier)
        : undefined;
      const dependency = {
        filename: context.filename,
        specifier:
          isBuiltin(specifier) && !specifier.startsWith("node:") ? `node:${specifier}` : specifier,
        forbiddenPackages,
        layout,
        ...(manifest?.name ? { ownPackage: manifest.name } : {}),
        ...(manifest ? { declaredPackages: manifest.dependencies } : {}),
      };
      let violation;
      if (target && layout === "app") {
        const resolved = existingTarget(context.filename, target, layout);
        if (resolved) {
          violation = checkDependency({ ...dependency, target: resolved });
        }
      }
      if (!target && matchPaths && !specifier.startsWith("node:")) {
        violation = mappedViolation(specifier, dependency);
      }
      violation ??= checkDependency({ ...dependency, ...(target ? { target } : {}) });
      if (violation) {
        context.report({
          node,
          messageId: violation.messageId,
          data: { reason: violation.reason },
        });
      }
    };
    const expression = (node: ESTree.Node) => {
      if (!active) {
        return;
      }
      if (node.type === "Literal" && typeof node.value === "string") {
        check(node, node.value);
      } else if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
        const value = node.quasis[0]?.value.cooked;
        if (value !== undefined && value !== null) {
          check(node, value);
        }
      } else {
        context.report({ node, messageId: "dynamic" });
      }
    };
    return {
      Program(program) {
        const filename = context.filename.replaceAll("\\", "/");
        active = filename.includes("/src/");
        if (!active) {
          return;
        }
        manifest = packageInfo(filename);
        const options = context.options[0];
        const object =
          options && typeof options === "object" && !Array.isArray(options) ? options : {};
        forbiddenPackages = strings(object.forbiddenPackages ?? []);
        layout = object.layout === "app" ? "app" : "module";
        const tsconfig =
          layout === "app" ? getTsconfig(filename, "tsconfig.json", undefined, true) : null;
        matchPaths = tsconfig ? createPathsMatcher(tsconfig) : undefined;
        const location = locate(filename, layout);
        if (!validLocation(location, layout, program)) {
          context.report({ node: program, messageId: "layout" });
          active = false;
        } else if (layout === "module" && location?.layer === "interface" && !isTypeFile(program)) {
          context.report({ node: program, messageId: "typesOnly" });
        } else if (location?.shared === "contracts" && !isContractFile(program)) {
          context.report({ node: program, messageId: "contractsOnly" });
        }
      },
      ImportDeclaration(node) {
        check(node.source, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          check(node.source, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value);
      },
      ImportExpression(node) {
        expression(node.source);
      },
      TSImportType(node) {
        check(node.source, node.source.value);
      },
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments[0]
        ) {
          expression(node.arguments[0]);
        }
      },
      TSImportEqualsDeclaration(node) {
        if (node.moduleReference.type === "TSExternalModuleReference") {
          expression(node.moduleReference.expression);
        }
      },
    };
  },
});
