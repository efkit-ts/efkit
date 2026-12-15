import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { basename, isAbsolute } from "node:path";
import type { ArchitectureOptions, DependencyPolicy, ImportPolicy } from "../types/policy.js";
import { compilePattern } from "../architecture/compile-pattern.js";
import { defineArchitecture } from "../architecture/define-architecture.js";
import { fileInfo } from "../architecture/file-info.js";
import { inspectProgram } from "../architecture/inspect-program.js";
import { resolveImport } from "../architecture/resolve-import.js";
import { policySchema } from "../contracts/consts/policy-schema.js";

type Pattern = ReturnType<typeof compilePattern>;

interface PreparedPolicy<T extends DependencyPolicy = DependencyPolicy> {
  readonly rule: T;
  readonly deny: readonly Pattern[];
  readonly allow: readonly Pattern[] | undefined;
  readonly allowTypeOnly: readonly Pattern[];
}

function preparePolicies<T extends DependencyPolicy>(
  rules: readonly T[],
  path: string,
): PreparedPolicy<T>[] {
  return rules.flatMap((rule) => {
    const captures = compilePattern(rule.from).match(path);
    if (!captures) {
      return [];
    }
    const compile = (pattern: string) => compilePattern(pattern, captures);
    if ((rule.ignore ?? []).some((pattern) => compile(pattern).match(path))) {
      return [];
    }
    return [
      {
        rule,
        deny: (rule.deny ?? []).map(compile),
        allow: rule.allow?.map(compile),
        allowTypeOnly: (rule.allowTypeOnly ?? []).map(compile),
      },
    ];
  });
}

function permitted(policy: PreparedPolicy, target: string, typeOnly: boolean): boolean {
  return (
    !policy.deny.some((pattern) => pattern.match(target)) &&
    (policy.allow === undefined ||
      policy.allow.some((pattern) => pattern.match(target)) ||
      (typeOnly && policy.allowTypeOnly.some((pattern) => pattern.match(target))))
  );
}

export default defineRule({
  meta: {
    type: "problem",
    schema: [policySchema],
    messages: {
      location: "'{{path}}' is outside the configured locations.",
      naming: "'{{path}}' must be named '{{pattern}}'.",
      declaration: "'{{path}}' may contain only {{allowed}} declarations.",
      executable: "'{{path}}' must contain only non-executable declarations.",
      typeImport: "'{{path}}' permits only type-only imports and re-exports.",
      dependency: "'{{from}}' must not depend on '{{target}}' (policy '{{policy}}').",
      import: "'{{from}}' must not import '{{target}}' (policy '{{policy}}').",
      dynamic: "Computed imports cannot be verified by the configured architecture policy.",
      unresolved: "Cannot resolve '{{target}}' for architecture checks.",
      outsideRoot: "'{{target}}' is outside the configured architecture root.",
      undeclared:
        "'{{target}}' is not a declared runtime dependency, or no package manifest is available.",
      selfImport: "Use a relative import instead of the current package's public entrypoint.",
    },
  },
  createOnce(context) {
    let options: ArchitectureOptions = {};
    let info: ReturnType<typeof fileInfo>;
    let resolve: ReturnType<typeof resolveImport> | undefined;
    let dependencies: PreparedPolicy[] = [];
    let external: PreparedPolicy<ImportPolicy>[] = [];
    const checkLocal = (
      node: ESTree.Node,
      specifier: string,
      paths: string[],
      path: string,
      typeOnly: boolean,
    ) => {
      for (const target of paths) {
        if (
          (target === ".." || target.startsWith("../") || isAbsolute(target)) &&
          options.imports &&
          options.imports.outsideRoot === "deny"
        ) {
          context.report({ node, messageId: "outsideRoot", data: { target: specifier } });
          return;
        }
        for (const policy of dependencies) {
          if (!permitted(policy, target, typeOnly)) {
            context.report({
              node,
              messageId: "dependency",
              data: { from: path, target, policy: policy.rule.from },
            });
            return;
          }
        }
      }
    };
    const checkExternal = (
      node: ESTree.Node,
      specifier: string,
      target: string,
      path: string,
      dependencies: string[] | undefined,
      typeOnly: boolean,
    ) => {
      const imports = options.imports || {};
      for (const policy of external) {
        if (!permitted(policy, target, typeOnly) || (policy.rule.typeOnly && !typeOnly)) {
          context.report({
            node,
            messageId: "import",
            data: { from: path, target: specifier, policy: policy.rule.from },
          });
          return;
        }
      }
      const name = target.startsWith("@")
        ? target.split("/").slice(0, 2).join("/")
        : target.split("/")[0];
      if (
        imports.declaredDependencies &&
        !target.startsWith("node:") &&
        (!name ||
          (!dependencies?.includes(name) &&
            !(
              imports.bundledDependencies?.includes(name) && info?.devDependencies?.includes(name)
            )))
      ) {
        context.report({ node, messageId: "undeclared", data: { target: name ?? specifier } });
      }
    };
    const check = (node: ESTree.Node, specifier: string, typeOnly = false) => {
      if (!info || !resolve) {
        return;
      }
      const imports = options.imports || {};
      if (imports.generatedModules?.some((prefix) => specifier.startsWith(prefix))) {
        return;
      }
      const packageName = specifier.startsWith("@")
        ? specifier.split("/").slice(0, 2).join("/")
        : specifier.split("/")[0];
      if (imports.noSelfImport && packageName === info.name) {
        context.report({ node, messageId: "selfImport" });
        return;
      }
      const target = resolve(specifier);
      if (target.kind === "local") {
        checkLocal(node, specifier, target.targets, info.path, typeOnly);
        return;
      }
      if (target.kind === "unresolved") {
        if (imports.unresolved === "deny") {
          context.report({ node, messageId: "unresolved", data: { target: specifier } });
        }
        return;
      }
      checkExternal(node, specifier, target.specifier, info.path, info.dependencies, typeOnly);
    };
    const expression = (node: ESTree.Node) => {
      if (!info) {
        return;
      }
      if (node.type === "Literal" && typeof node.value === "string") {
        check(node, node.value);
      } else if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
        const value = node.quasis[0]?.value.cooked;
        if (value != null) {
          check(node, value);
        }
      } else if (options.imports && options.imports.dynamic === "deny") {
        context.report({ node, messageId: "dynamic" });
      }
    };
    const checkNaming = (
      program: ESTree.Program,
      path: string,
      inspected: ReturnType<typeof inspectProgram>,
    ) => {
      for (const rule of options.naming || []) {
        const captures = compilePattern(rule.files).match(path);
        if (
          !captures ||
          (rule.allowBarrels && inspected.barrel) ||
          rule.ignore?.some((pattern) => compilePattern(pattern, captures).match(path)) ||
          (rule.when &&
            !inspected.declarations.some((declaration) => declaration.kind === rule.when))
        ) {
          continue;
        }
        if (!compilePattern(rule.match, captures).match(basename(path))) {
          context.report({
            node: program,
            messageId: "naming",
            data: { path, pattern: rule.match },
          });
        }
      }
    };
    const checkDeclarations = (
      program: ESTree.Program,
      path: string,
      inspected: ReturnType<typeof inspectProgram>,
    ) => {
      for (const rule of options.declarations || []) {
        if (!compilePattern(rule.files).match(path)) {
          continue;
        }
        if (inspected.declarations.some(({ kind }) => !kind || !rule.allow.includes(kind))) {
          context.report({
            node: program,
            messageId: "declaration",
            data: { path, allowed: rule.allow.join(", ") || "no" },
          });
        } else if (
          rule.nonExecutable &&
          inspected.declarations.some(({ executable }) => executable)
        ) {
          context.report({ node: program, messageId: "executable", data: { path } });
        }
        if (rule.typeOnlyImports) {
          for (const node of inspected.valueImports) {
            context.report({ node, messageId: "typeImport", data: { path } });
          }
        }
      }
    };
    return {
      Program(program) {
        const raw: unknown = context.options[0] ?? {};
        // Oxlint validates these options against policySchema before invoking the rule.
        options = defineArchitecture(raw as ArchitectureOptions);
        info = undefined;
        resolve = undefined;
        dependencies = [];
        external = [];
        if (
          !options.locations &&
          !options.naming &&
          !options.declarations &&
          !options.dependencies &&
          !options.imports
        ) {
          return;
        }
        info = fileInfo(context.filename, options.root);
        if (!info) {
          return;
        }
        const path = info.path;
        if (options.ignore?.some((pattern) => compilePattern(pattern).match(path))) {
          info = undefined;
          return;
        }
        dependencies = preparePolicies(options.dependencies || [], path);
        external = preparePolicies((options.imports && options.imports.rules) || [], path);
        const inspected = inspectProgram(program);
        if (
          options.locations &&
          !(options.locations.allowBarrels && inspected.barrel) &&
          !options.locations.allow.some((pattern) => compilePattern(pattern).match(path))
        ) {
          context.report({ node: program, messageId: "location", data: { path: info.path } });
        }
        checkNaming(program, path, inspected);
        checkDeclarations(program, path, inspected);
        if (options.imports || options.dependencies) {
          resolve = resolveImport(context.filename, info.root);
        }
      },
      ImportDeclaration(node) {
        const typeOnly =
          node.importKind === "type" ||
          (node.specifiers.length > 0 &&
            node.specifiers.every(
              (specifier) =>
                specifier.type === "ImportSpecifier" && specifier.importKind === "type",
            ));
        check(node.source, node.source.value, typeOnly);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          check(
            node.source,
            node.source.value,
            node.exportKind === "type" ||
              (node.specifiers.length > 0 &&
                node.specifiers.every((specifier) => specifier.exportKind === "type")),
          );
        }
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value, node.exportKind === "type");
      },
      ImportExpression(node) {
        expression(node.source);
      },
      TSImportType(node) {
        check(node.source, node.source.value, true);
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
