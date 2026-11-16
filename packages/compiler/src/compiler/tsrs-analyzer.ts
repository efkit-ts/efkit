import { API, SymbolFlags } from "tsrs/sync";
import { realpathSync } from "node:fs";
import {
  SyntaxKind,
  isAsExpression,
  isArrayLiteralExpression,
  isCallExpression,
  isClassDeclaration,
  isConstructorDeclaration,
  isDecorator,
  isExportDeclaration,
  isIdentifier,
  isImportClause,
  isImportDeclaration,
  isImportSpecifier,
  isMethodDeclaration,
  isInterfaceDeclaration,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAssignment,
  isPropertyAccessExpression,
  isQualifiedName,
  isSatisfiesExpression,
  isSpreadElement,
  isStringLiteral,
  isTypeReferenceNode,
  isVariableDeclaration,
} from "tsrs/ast";
import type { Checker, Symbol as CompilerSymbol } from "tsrs/sync";
import type {
  CallExpression,
  ClassDeclaration,
  Node,
  ObjectLiteralExpression,
  ParameterDeclaration,
  SourceFile,
} from "tsrs/ast";
import type { Injection } from "../types/compiler.js";

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  node.forEachChild((child) => {
    walk(child, visit);
  });
}

function symbolAt(checker: Checker, node: Node): CompilerSymbol | undefined {
  const symbol = checker.getSymbolAtLocation(node);
  return symbol && symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function fail(node: Node, message: string): never {
  const source = node.getSourceFile();
  const line = source.text.slice(0, node.getStart()).split("\n").length;
  throw new Error(`${source.fileName}:${line}: ${message}`);
}

function checkValueImport(checker: Checker, parameter: ParameterDeclaration, name: Node) {
  const imported = checker.getSymbolAtLocation(name);
  for (const handle of imported?.declarations ?? []) {
    const declaration = handle.resolve();
    if (!declaration) fail(parameter, "Cannot resolve the injection token declaration");
    let node: Node = declaration;
    while (node.kind !== SyntaxKind.SourceFile) {
      if (
        (isImportSpecifier(node) && node.isTypeOnly) ||
        (isImportClause(node) && node.phaseModifier === SyntaxKind.TypeKeyword)
      )
        fail(parameter, "Injection tokens need a value import, not an import type");
      node = node.parent;
    }
  }
}

function dependency(checker: Checker, parameter: ParameterDeclaration): string {
  if (!parameter.type)
    return fail(
      parameter,
      "Constructor injection requires an explicit class type; use a factory provider",
    );
  const type = parameter.type;
  if (!isTypeReferenceNode(type) || type.typeArguments?.length)
    return fail(parameter, "Cannot infer a runtime token from this type; use a factory provider");
  const symbol = symbolAt(checker, type.typeName);
  if (!symbol || !(symbol.flags & SymbolFlags.Class))
    return fail(
      parameter,
      "Injection requires a class or abstract class token; use a factory provider",
    );
  let name = type.typeName;
  while (isQualifiedName(name)) name = name.left;
  checkValueImport(checker, parameter, name);
  return type.typeName.getText();
}

function collectExports(
  checker: Checker,
  module: CompilerSymbol,
  markers: Map<number, string>,
  composerSymbols: Set<number>,
) {
  for (const exported of checker.getExportsOfModule(module)) {
    const symbol =
      exported.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    if (symbol.name === "ModuleComposer") composerSymbols.add(symbol.id);
    if (
      [
        "Module",
        "UseModule",
        "UseProvider",
        "UseLayer",
        "UseLogger",
        "ProviderModule",
        "On",
        "UseMiddleware",
        "bootstrap",
        "createApplication",
        "createModuleApplication",
        "createApplicationHost",
        "applicationLayer",
        "application",
      ].includes(symbol.name)
    )
      markers.set(symbol.id, symbol.name);
  }
}

function frameworkSpecifier(node: Node, packages: ReadonlySet<string>) {
  if (!isImportDeclaration(node) && !isExportDeclaration(node)) return;
  const specifier = node.moduleSpecifier;
  return specifier && isStringLiteral(specifier) && packages.has(specifier.text)
    ? specifier
    : undefined;
}

function collectMarkers(sources: readonly SourceFile[], checker: Checker) {
  const markers = new Map<number, string>();
  const composerSymbols = new Set<number>();
  const inspected = new Set<number>();
  const packages = new Set([
    "@effex/core",
    "@effex/core/contracts",
    "@effex/core/runtime",
    "@effex/events",
    "@effex/logger",
    "@effex/app",
    "@effex/app/effect",
    "@effex/app/host",
  ]);
  for (const source of sources) {
    for (const node of source.statements) {
      const specifier = frameworkSpecifier(node, packages);
      if (!specifier) continue;
      const module = checker.getSymbolAtLocation(specifier);
      if (!module) fail(node, `Cannot resolve ${specifier.text}; check tsconfig module resolution`);
      if (inspected.has(module.id)) continue;
      inspected.add(module.id);
      collectExports(checker, module, markers, composerSymbols);
    }
  }
  return { markers, composerSymbols };
}

class InjectionDiscovery {
  readonly injected = new Set<ClassDeclaration>();
  readonly factoryManaged = new Set<number>();
  readonly classProviders = new Set<ClassDeclaration>();
  readonly #modules = new Set<ClassDeclaration>();
  readonly #explored = new Set<Node>();

  constructor(
    private readonly checker: Checker,
    private readonly markers: ReadonlyMap<number, string>,
    private readonly composerSymbols: ReadonlySet<number>,
  ) {}

  #marker(node: Node): string | undefined {
    const symbol = symbolAt(this.checker, node);
    return symbol ? this.markers.get(symbol.id) : undefined;
  }

  #referencedClass(node: Node, seen = new Set<Node>()): ClassDeclaration | undefined {
    if (seen.has(node)) return undefined;
    seen.add(node);
    const declaration = symbolAt(this.checker, node)?.valueDeclaration?.resolve();
    if (declaration && isClassDeclaration(declaration)) return declaration;
    if (
      declaration &&
      isVariableDeclaration(declaration) &&
      declaration.initializer &&
      isIdentifier(declaration.initializer)
    )
      return this.#referencedClass(declaration.initializer, seen);
    return undefined;
  }

  #classProvider(node: Node): boolean {
    const declaration = this.#referencedClass(node);
    if (!declaration) return false;
    if (!declaration.getSourceFile().isDeclarationFile) {
      this.injected.add(declaration);
      this.classProviders.add(declaration);
    }
    return true;
  }

  #module(node: Node): void {
    const declaration = this.#referencedClass(node);
    if (declaration && !declaration.getSourceFile().isDeclarationFile) {
      this.#modules.add(declaration);
      this.injected.add(declaration);
    }
  }

  #applicationRoot(node: Node): void {
    // Effect service keys can be classes without being class-root modules.
    const type = this.checker.getTypeAtLocation(node);
    if (!this.checker.getPropertyOfType(type, "~effect/Effect")) this.#module(node);
  }

  #middleware(node: Node, seen = new Set<Node>()): void {
    if (seen.has(node)) return;
    seen.add(node);
    const declaration = this.#referencedClass(node);
    if (declaration && !declaration.getSourceFile().isDeclarationFile) {
      this.injected.add(declaration);
      return;
    }
    if (
      isSpreadElement(node) ||
      isAsExpression(node) ||
      isSatisfiesExpression(node) ||
      isParenthesizedExpression(node)
    )
      this.#middleware(node.expression, seen);
    if (isArrayLiteralExpression(node))
      for (const element of node.elements) this.#middleware(element, seen);
    if (isIdentifier(node)) {
      const variable = symbolAt(this.checker, node)?.valueDeclaration?.resolve();
      if (variable && isVariableDeclaration(variable) && variable.initializer)
        this.#middleware(variable.initializer, seen);
    }
  }

  #factoryProvider(node: ObjectLiteralExpression): void {
    const properties = node.properties.filter(isPropertyAssignment);
    if (
      !properties.some((property) =>
        ["useFactory", "useEffect", "useValue"].includes(property.name.getText()),
      )
    )
      return;
    const token = properties.find((property) => property.name.getText() === "token");
    const symbol = token ? symbolAt(this.checker, token.initializer) : undefined;
    if (symbol) this.factoryManaged.add(symbol.id);
  }

  #providers(node: Node): void {
    if (this.#explored.has(node)) return;
    this.#explored.add(node);
    if (isObjectLiteralExpression(node)) this.#factoryProvider(node);
    if (isIdentifier(node)) {
      const declaration = symbolAt(this.checker, node)?.valueDeclaration?.resolve();
      if (declaration && isVariableDeclaration(declaration) && declaration.initializer)
        this.#providers(declaration.initializer);
    }
    if (isPropertyAssignment(node) && ["useClass", "service"].includes(node.name.getText())) {
      if (!this.#classProvider(node.initializer))
        fail(
          node,
          "A class provider must reference a class; use useFactory for dynamic construction",
        );
      return;
    }
    node.forEachChild((child) => {
      this.#providers(child);
    });
  }

  #decorators(node: ClassDeclaration): void {
    for (const modifier of node.modifiers ?? []) {
      if (!isDecorator(modifier) || !isCallExpression(modifier.expression)) continue;
      const kind = this.#marker(modifier.expression.expression);
      if (kind === "On") this.injected.add(node);
      if (
        kind === "Module" ||
        kind === "UseModule" ||
        kind === "UseProvider" ||
        kind === "UseLayer" ||
        kind === "UseLogger"
      ) {
        this.#modules.add(node);
        this.injected.add(node);
      }
    }
  }

  #composerCall(node: CallExpression): boolean {
    if (!isPropertyAccessExpression(node.expression) || node.expression.name.text !== "compose")
      return false;
    const symbol = symbolAt(this.checker, node.expression.name);
    return Boolean(
      symbol?.declarations?.some((handle) => {
        const parent = handle.resolve()?.parent;
        return (
          parent &&
          isInterfaceDeclaration(parent) &&
          this.composerSymbols.has(this.checker.getSymbolOfDeclaration(parent).id)
        );
      }),
    );
  }

  #providerCall(node: CallExpression): void {
    const first = node.arguments[0];
    if (!first) return;
    if (node.arguments.length === 2) {
      const symbol = symbolAt(this.checker, first);
      if (symbol) this.factoryManaged.add(symbol.id);
    } else if (!this.#classProvider(first)) this.#providers(first);
  }

  #call(node: CallExpression): void {
    const first = node.arguments[0];
    if (!first) return;
    const kind = this.#marker(node.expression);
    if (
      kind === "UseModule" ||
      kind === "bootstrap" ||
      kind === "createModuleApplication" ||
      kind === "createApplicationHost" ||
      kind === "applicationLayer"
    )
      this.#module(first);
    if (kind === "createApplication" || kind === "application") this.#applicationRoot(first);
    if (kind === "UseMiddleware") for (const argument of node.arguments) this.#middleware(argument);
    if (this.#composerCall(node)) this.#module(first);
    if (kind === "UseModule" && this.#marker(first) === "ProviderModule" && node.arguments[1])
      this.#providers(node.arguments[1]);
    if (kind === "UseProvider" || kind === "UseLayer") this.#providerCall(node);
  }

  discover(sources: readonly SourceFile[]): void {
    for (const source of sources) {
      walk(source, (node) => {
        if (isClassDeclaration(node)) this.#decorators(node);
        if (isCallExpression(node)) this.#call(node);
      });
    }
    for (const target of this.#modules) {
      for (const member of target.members) {
        if (
          isMethodDeclaration(member) &&
          member.name.getText() === "configure" &&
          member.modifiers?.some((modifier) => modifier.kind === SyntaxKind.StaticKeyword) &&
          member.body
        )
          this.#providers(member.body);
      }
    }
  }
}

function injectionFor(target: ClassDeclaration, checker: Checker): Injection {
  const constructor = target.members.find(
    (member) => isConstructorDeclaration(member) && member.body !== undefined,
  );
  if (
    !constructor &&
    target.heritageClauses?.some((clause) => clause.token === SyntaxKind.ExtendsKeyword)
  )
    fail(target, "Inherited constructors require an explicit constructor or a factory provider");
  const parameters =
    constructor && isConstructorDeclaration(constructor) ? constructor.parameters : [];
  for (const parameter of parameters)
    if (parameter.dotDotDotToken) fail(parameter, "Rest parameters require a factory provider");
  const tokens = parameters.map((parameter) => dependency(checker, parameter));
  if (!target.name) fail(target, "Injectable classes must have a name");
  const decorator = target.modifiers?.find(isDecorator);
  return {
    position: decorator?.getStart() ?? target.getStart(),
    name: target.name.text,
    tokens,
  };
}

export function analyze(api: API, config: string): Map<string, readonly Injection[]> {
  const snapshot = api.createSnapshot({ openProjects: [config] });
  const project = snapshot.getConfiguredProject(config);
  if (!project) throw new Error(`Cannot open compiler project: ${config}`);
  const sources = project.program
    .getSourceFileNames()
    .filter((name) => !name.includes("/node_modules/") && !/\.d\.[cm]?ts$/.test(name))
    .map((name) => project.program.getSourceFile(name))
    .filter((source) => source !== undefined);
  const { markers, composerSymbols } = collectMarkers(sources, project.checker);
  const discovery = new InjectionDiscovery(project.checker, markers, composerSymbols);
  discovery.discover(sources);
  const result = new Map<string, Injection[]>();
  for (const target of discovery.injected) {
    if (
      discovery.factoryManaged.has(project.checker.getSymbolOfDeclaration(target).id) &&
      !discovery.classProviders.has(target)
    )
      continue;
    const injection = injectionFor(target, project.checker);
    const file = realpathSync(target.getSourceFile().fileName);
    const injections = result.get(file) ?? [];
    injections.push(injection);
    result.set(file, injections);
  }
  return result;
}
