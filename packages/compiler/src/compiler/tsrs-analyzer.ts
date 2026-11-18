import { API, SymbolFlags } from "tsrs/sync";
import { realpathSync } from "node:fs";
import {
  SyntaxKind,
  isClassDeclaration,
  isConstructorDeclaration,
  isDecorator,
  isImportClause,
  isImportSpecifier,
  isQualifiedName,
  isTypeReferenceNode,
} from "tsrs/ast";
import type { Checker } from "tsrs/sync";
import type { ClassDeclaration, Node, ParameterDeclaration } from "tsrs/ast";
import type { Injection } from "../types/compiler.js";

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

export function analyze(api: API, config: string): Map<string, readonly Injection[]> {
  const snapshot = api.createSnapshot({ openProjects: [config] });
  const project = snapshot.getConfiguredProject(config);
  if (!project) {
    throw new Error(`Cannot open compiler project: ${config}`);
  }
  const result = new Map<string, Injection[]>();
  for (const name of project.program.getSourceFileNames()) {
    if (name.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(name)) {
      continue;
    }
    const source = project.program.getSourceFile(name);
    if (!source) {
      continue;
    }
    const entries: Injection[] = [];
    const visit = (node: Node): void => {
      if (
        isClassDeclaration(node) &&
        !node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword)
      ) {
        entries.push(injectionFor(node, project.checker));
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
