import type { ClassDeclaration, Node, ParameterDeclaration, SourceFile } from "tsrs/ast";
import type { Checker, Program, Symbol as TypeSymbol } from "tsrs/sync";
import { realpathSync } from "node:fs";
import {
  SyntaxKind,
  isClassDeclaration,
  isConstructorDeclaration,
  isDecorator,
  isImportClause,
  isImportDeclaration,
  isImportSpecifier,
  isQualifiedName,
  isStringLiteral,
  isTypeReferenceNode,
} from "tsrs/ast";
import { API, SymbolFlags } from "tsrs/sync";
import type { Injection } from "../types/compiler.js";
import { serviceAccess } from "./service-access.js";

interface Diagnostic {
  readonly error: string;
}

function diagnostic(node: Node, message: string): Diagnostic {
  const source = node.getSourceFile();
  const line = source.text.slice(0, node.getStart()).split("\n").length;
  return { error: `${source.fileName}:${line}: ${message}` };
}

function importDiagnostic(checker: Checker, parameter: ParameterDeclaration, name: Node) {
  const imported = checker.getSymbolAtLocation(name);
  for (const handle of imported?.declarations ?? []) {
    const declaration = handle.resolve();
    if (!declaration) {
      return diagnostic(parameter, "Cannot resolve the injection token declaration");
    }
    let node: Node = declaration;
    while (node.kind !== SyntaxKind.SourceFile) {
      if (
        (isImportSpecifier(node) && node.isTypeOnly) ||
        (isImportClause(node) && node.phaseModifier === SyntaxKind.TypeKeyword)
      ) {
        return diagnostic(parameter, "Injection tokens need a value import, not an import type");
      }
      node = node.parent;
    }
  }
  return undefined;
}

function dependency(checker: Checker, parameter: ParameterDeclaration): string | Diagnostic {
  if (parameter.dotDotDotToken) {
    return diagnostic(parameter, "Rest parameters require a factory provider");
  }
  if (!parameter.type) {
    return diagnostic(
      parameter,
      "Constructor injection requires an explicit class type; use a factory provider",
    );
  }
  const type = parameter.type;
  if (!isTypeReferenceNode(type) || type.typeArguments?.length) {
    return diagnostic(
      parameter,
      "Cannot infer a runtime token from this type; use a factory provider",
    );
  }
  const imported = checker.getSymbolAtLocation(type.typeName);
  const symbol =
    imported?.flags && imported.flags & SymbolFlags.Alias
      ? checker.getAliasedSymbol(imported)
      : imported;
  if (!symbol || !(symbol.flags & SymbolFlags.Class)) {
    return diagnostic(
      parameter,
      "Injection requires a class or abstract class token; use a factory provider",
    );
  }
  let name = type.typeName;
  while (isQualifiedName(name)) {
    name = name.left;
  }
  return importDiagnostic(checker, parameter, name) ?? type.typeName.getText();
}

function injectionFor(target: ClassDeclaration, checker: Checker): Injection {
  const constructor = target.members.find(
    (member) => isConstructorDeclaration(member) && member.body !== undefined,
  );
  const tokens: string[] = [];
  const decorators = target.modifiers?.filter(isDecorator) ?? [];
  const first = decorators[0];
  const entry = {
    position: decorators.at(-1)?.end ?? target.getStart(),
    ...(first ? { outerPosition: first.getStart() } : {}),
    name: target.name?.text ?? "(anonymous)",
    tokens,
  };
  if (
    !constructor &&
    target.heritageClauses?.some((clause) => clause.token === SyntaxKind.ExtendsKeyword)
  ) {
    return {
      ...entry,
      ...diagnostic(
        target,
        "Inherited constructors require an explicit constructor or a factory provider",
      ),
    };
  }
  if (!constructor || !isConstructorDeclaration(constructor)) {
    return entry;
  }
  for (const parameter of constructor.parameters) {
    const token = dependency(checker, parameter);
    if (typeof token !== "string") {
      return { ...entry, tokens: [], ...token };
    }
    entry.tokens.push(token);
  }
  return entry;
}

/** The canonical `serviceKey` function of `@effex/core` as `source` resolves the package. */
function serviceKeyExport(
  program: Program,
  checker: Checker,
  source: SourceFile,
): TypeSymbol | undefined {
  // A file without imports cannot reach the export, even through a local re-export.
  const specifier = source.statements.find(isImportDeclaration)?.moduleSpecifier;
  if (!specifier || !isStringLiteral(specifier)) {
    return undefined;
  }
  const mode = program.getModeForUsageLocation(source.fileName, specifier);
  const resolved = program.getResolvedModule(source.fileName, "@effex/core", mode);
  const module = resolved && program.getSourceFile(resolved.resolvedFileName);
  const owner = module && checker.getSymbolOfSourceFile(module.fileName);
  const member = owner && checker.getMemberInModuleExports(owner, "serviceKey");
  if (!member) {
    return undefined;
  }
  const canonical = member.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(member) : member;
  return checker.isUnknownSymbol(canonical) ? undefined : canonical;
}

export function analyze(api: API, config: string): Map<string, readonly Injection[]> {
  const snapshot = api.createSnapshot({ openProjects: [config] });
  const project = snapshot.getConfiguredProject(config);
  if (!project) {
    throw new Error(`Cannot open compiler project: ${config}`);
  }
  const { program, checker } = project;
  const result = new Map<string, Injection[]>();
  for (const name of program.getSourceFileNames()) {
    if (name.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(name)) {
      continue;
    }
    const source = program.getSourceFile(name);
    if (!source) {
      continue;
    }
    const entries: Injection[] = [];
    // Resolved once per file, on its first class.
    let canonical: TypeSymbol | undefined;
    let resolved = false;
    const visit = (node: Node): void => {
      if (
        isClassDeclaration(node) &&
        !node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword)
      ) {
        if (!resolved) {
          canonical = serviceKeyExport(program, checker, source);
          resolved = true;
        }
        const entry = injectionFor(node, checker);
        const services = serviceAccess(node, checker, canonical);
        entries.push(services ? { ...entry, services } : entry);
      }
      node.forEachChild(visit);
    };
    visit(source);
    if (entries.length) {
      result.set(realpathSync(source.fileName), entries);
    }
  }
  return result;
}
