import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { createPathsMatcher, getTsconfig } from "get-tsconfig";
import { dirname, isAbsolute, resolve } from "node:path";
import { existingTarget } from "../architecture/existing-target.js";

function isBarrel(program: ESTree.Program): boolean {
  return (
    program.body.length > 0 &&
    program.body.every(
      (statement) => statement.type === "ExportNamedDeclaration" && statement.source !== null,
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
    if (statement.type === "VariableDeclaration") {
      return statement.declare;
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

function isContractFile(program: ESTree.Program): boolean {
  return program.body.every((statement) => {
    if (statement.type === "ImportDeclaration" || statement.type === "ExportAllDeclaration") {
      return true;
    }
    const declaration =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
    if (!declaration) {
      return statement.type === "ExportNamedDeclaration";
    }
    if (
      declaration.type === "TSInterfaceDeclaration" ||
      declaration.type === "TSTypeAliasDeclaration" ||
      declaration.type === "TSEnumDeclaration"
    ) {
      return true;
    }
    if (declaration.type === "VariableDeclaration") {
      return (
        declaration.kind === "const" &&
        declaration.declarations.every(
          ({ init }) =>
            !init ||
            (init.type !== "ArrowFunctionExpression" && init.type !== "FunctionExpression"),
        )
      );
    }
    return (
      declaration.type === "ClassDeclaration" &&
      Reflect.get(declaration, "abstract") === true &&
      !declaration.superClass &&
      declaration.body.body.every(
        (member) =>
          member.type === "TSAbstractMethodDefinition" ||
          member.type === "TSAbstractPropertyDefinition",
      )
    );
  });
}

function contractDeclarations(program: ESTree.Program): ESTree.Node[] {
  return program.body.flatMap((statement) => {
    if (statement.type === "ImportDeclaration" || statement.type === "ExportAllDeclaration") {
      return [];
    }
    if (statement.type === "ExportNamedDeclaration") {
      return statement.declaration ? [statement.declaration] : [];
    }
    return [statement];
  });
}

function matchesSuffix(
  category: string | undefined,
  hasEnum: boolean,
  stem: string,
  folders: string[],
): boolean {
  if (category === "consts") {
    return !hasEnum || stem.endsWith(".enum");
  }
  if (category === "dtos") {
    return stem.endsWith(".dto");
  }
  if (category === "abstracts") {
    return stem.endsWith(".abstract");
  }
  return folders.some(
    (folder) =>
      folder !== "contracts" && stem.endsWith(`.${folder === "services" ? "service" : folder}`),
  );
}

export default defineRule({
  meta: {
    type: "problem",
    schema: [
      {
        type: "object",
        properties: { layout: { enum: ["package", "app"] } },
        additionalProperties: false,
      },
    ],
    messages: {
      layout:
        "Place code in its type folder and name it <name>.<folder>.ts (services use .service.ts); module files belong at the module root.",
      typesOnly: "The types folder may contain only types, interfaces and type-only imports.",
      contractsOnly:
        "The contracts folder may contain only constants, enums, types and abstract contracts.",
      dtosOnly: "The dtos folder may contain only types and interfaces.",
      constsOnly: "The consts folder may contain only constants and enums.",
      abstractsOnly: "The abstracts folder may contain only abstract classes.",
      libDependency: "lib must not depend on Effex or non-library implementation code.",
    },
  },
  createOnce(context) {
    let libRoot: string | undefined;
    let sourceRoot: string | undefined;
    let sharedLibRoot: string | undefined;
    let matchPaths: ReturnType<typeof createPathsMatcher> | undefined;
    let layout: "package" | "app" = "package";
    const checkCandidates = (node: ESTree.Node, specifier: string, typeOnly: boolean) => {
      if (!libRoot || !sourceRoot) {
        return;
      }
      const candidates = specifier.startsWith(".")
        ? [resolve(dirname(context.filename), specifier)]
        : (matchPaths?.(specifier) ?? []);
      for (const candidate of candidates) {
        const target = (
          existingTarget(context.filename, candidate, layout === "app" ? "app" : "module") ??
          (specifier.startsWith(".") ? candidate : undefined)
        )?.replaceAll("\\", "/");
        if (!target) {
          continue;
        }
        const inLib =
          target.startsWith(`${libRoot}/`) ||
          Boolean(sharedLibRoot && target.startsWith(`${sharedLibRoot}/`));
        const inTypes = typeOnly && target.startsWith(`${sourceRoot}/types/`);
        if (!inLib && !inTypes) {
          context.report({ node, messageId: "libDependency" });
          return;
        }
      }
    };
    const check = (node: ESTree.Node, specifier: string, typeOnly = false) => {
      if (!libRoot || !sourceRoot) {
        return;
      }
      if (specifier === "@effex" || specifier.startsWith("@effex/")) {
        context.report({ node, messageId: "libDependency" });
        return;
      }
      if (specifier.startsWith("#") || isAbsolute(specifier)) {
        context.report({ node, messageId: "libDependency" });
        return;
      }
      checkCandidates(node, specifier, typeOnly);
    };
    const checkDeclarations = (
      program: ESTree.Program,
      folders: string[],
      contracts: number,
      category: string | undefined,
      declarations: ESTree.Node[],
    ) => {
      if (folders.includes("types") && !isTypeFile(program)) {
        context.report({ node: program, messageId: "typesOnly" });
      }
      if (contracts >= 0 && !isContractFile(program)) {
        context.report({ node: program, messageId: "contractsOnly" });
      }
      if (
        category === "dtos" &&
        declarations.some(
          (declaration) =>
            declaration.type !== "TSInterfaceDeclaration" &&
            declaration.type !== "TSTypeAliasDeclaration",
        )
      ) {
        context.report({ node: program, messageId: "dtosOnly" });
      }
      if (
        category === "consts" &&
        declarations.some(
          (declaration) =>
            declaration.type !== "TSEnumDeclaration" &&
            !(declaration.type === "VariableDeclaration" && declaration.kind === "const"),
        )
      ) {
        context.report({ node: program, messageId: "constsOnly" });
      }
      if (
        category === "abstracts" &&
        declarations.some(
          (declaration) =>
            declaration.type !== "ClassDeclaration" ||
            Reflect.get(declaration, "abstract") !== true,
        )
      ) {
        context.report({ node: program, messageId: "abstractsOnly" });
      }
    };
    const checkRootFile = (program: ESTree.Program, file: string) => {
      if (!(file.endsWith(".module.ts") || isBarrel(program))) {
        context.report({ node: program, messageId: "layout" });
      }
    };
    const checkFile = (program: ESTree.Program, parts: string[], app: boolean) => {
      const file = parts.at(-1);
      if (!file) {
        return;
      }
      if (parts.length === 1) {
        checkRootFile(program, file);
        return;
      }
      if (
        !app &&
        parts.length === 2 &&
        parts[0] !== "contracts" &&
        (file.endsWith(".module.ts") || (file === "index.ts" && isBarrel(program)))
      ) {
        return;
      }
      const folders = parts.slice(0, -1);
      const stem = file.replace(/\.[cm]?[jt]sx?$/, "");
      const contracts = folders.indexOf("contracts");
      if (contracts === folders.length - 1 && file === "index.ts" && isBarrel(program)) {
        return;
      }
      const category = contracts < 0 ? undefined : folders[contracts + 1];
      const declarations = contracts < 0 ? [] : contractDeclarations(program);
      const hasEnum = declarations.some((declaration) => declaration.type === "TSEnumDeclaration");
      const matchingSuffix = matchesSuffix(category, hasEnum, stem, folders);
      if (stem === file || (contracts >= 0 && !category) || !matchingSuffix) {
        context.report({ node: program, messageId: "layout" });
      }
      checkDeclarations(program, folders, contracts, category, declarations);
      const lib = folders.indexOf("lib");
      if (lib >= 0) {
        sourceRoot = `${sourceRoot}/${folders.slice(0, lib).join("/")}`.replace(/\/$/, "");
        libRoot = `${sourceRoot}/lib`;
        const tsconfig = getTsconfig(context.filename, "tsconfig.json", undefined, true);
        matchPaths = tsconfig ? createPathsMatcher(tsconfig) : undefined;
      }
    };
    return {
      Program(program) {
        libRoot = undefined;
        sourceRoot = undefined;
        sharedLibRoot = undefined;
        matchPaths = undefined;
        const normalized = context.filename.replaceAll("\\", "/");
        const index = normalized.indexOf("/src/");
        if (index < 0) {
          return;
        }
        const root = normalized.slice(0, index + 4);
        const parts = normalized.slice(index + 5).split("/");
        const options = context.options[0];
        const app = Boolean(
          options &&
          typeof options === "object" &&
          !Array.isArray(options) &&
          Reflect.get(options, "layout") === "app",
        );
        layout = app ? "app" : "package";
        if (app) {
          if (parts[0] === "modules" || parts[0] === "infrastructure") {
            if (parts.length < 3) {
              context.report({ node: program, messageId: "layout" });
              return;
            }
            sourceRoot = `${root}/${parts[0]}/${parts[1]}`;
            sharedLibRoot = `${root}/lib`;
            parts.splice(0, 2);
          } else if (parts[0] === "contracts") {
            sourceRoot = root;
          } else {
            return;
          }
        } else {
          sourceRoot = root;
        }
        checkFile(program, parts, app);
      },
      ImportDeclaration(node) {
        check(node.source, node.source.value, node.importKind === "type");
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          check(node.source, node.source.value, node.exportKind === "type");
        }
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value, node.exportKind === "type");
      },
      ImportExpression(node) {
        if (node.source.type === "Literal" && typeof node.source.value === "string") {
          check(node.source, node.source.value);
        } else if (libRoot) {
          context.report({ node, messageId: "libDependency" });
        }
      },
      TSImportType(node) {
        check(node.source, node.source.value, true);
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require") {
          if (
            node.arguments[0]?.type === "Literal" &&
            typeof node.arguments[0].value === "string"
          ) {
            check(node.arguments[0], node.arguments[0].value);
          } else if (libRoot) {
            context.report({ node, messageId: "libDependency" });
          }
        }
      },
    };
  },
});
