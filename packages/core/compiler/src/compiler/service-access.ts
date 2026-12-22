import type {
  Block,
  CallExpression,
  ClassDeclaration,
  FunctionExpression,
  Identifier,
  MethodDeclaration,
  Node,
  ObjectLiteralElementLike,
  SourceFile,
} from "tsrs/ast";
import type { Checker, Symbol as TypeSymbol, Type } from "tsrs/async";
import {
  SyntaxKind,
  isArrowFunction,
  isCallExpression,
  isClassDeclaration,
  isClassExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isGetAccessorDeclaration,
  isIdentifier,
  isMethodDeclaration,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSetAccessorDeclaration,
  isStringLiteral,
} from "tsrs/ast";
import { SymbolFlags, TypeFlags } from "tsrs/async";
import type { ServiceAccess } from "../types/compiler.js";
import { children } from "./children.js";

/** The `@efkit/core` types a generator argument is written against; core's driver runs it, not the method. */
export interface LazyTypes {
  readonly generator: TypeSymbol | undefined;
  readonly options: TypeSymbol | undefined;
}

/** A token argument, `Token` or `Tokens.Token`, with the binding the emitted fact has to reach. */
interface TokenReference {
  readonly reference: string;
  readonly symbol: TypeSymbol;
  readonly binding: Identifier;
  /** `Tokens.Token` reaches the class through the `Tokens` namespace import. */
  readonly namespaced: boolean;
}

type ServiceUse = {
  readonly position: number;
  readonly hoisted: boolean;
} & ({ readonly token: TokenReference } | { readonly error: string });

/** Follow import and re-export aliases; `getAliasedSymbol` accepts an alias only. */
async function dereference(checker: Checker, symbol: TypeSymbol): Promise<TypeSymbol> {
  return symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function member(node: ObjectLiteralElementLike, name: string): boolean {
  if (!("name" in node) || !node.name) {
    return false;
  }
  return (isIdentifier(node.name) || isStringLiteral(node.name)) && node.name.text === name;
}

/** A provider literal (`{ token, use }`): what its `use` factory reads belongs to the provider. */
function useFactory(node: Node): boolean {
  if (!isObjectLiteralExpression(node.parent)) {
    return false;
  }
  if (!node.parent.properties.some((property) => member(property, "token"))) {
    return false;
  }
  if (isMethodDeclaration(node)) {
    return member(node, "use");
  }
  return (
    isPropertyAssignment(node) && member(node, "use") && isFunctionExpression(node.initializer)
  );
}

/** A generator expression passed where core's `LazyGenerator` or `LazyOptions` is expected. */
async function lazyArgument(
  node: FunctionExpression,
  checker: Checker,
  lazy: LazyTypes,
): Promise<boolean> {
  if (!node.asteriskToken || (!lazy.generator && !lazy.options)) {
    return false;
  }
  const call = node.parent;
  if (!isCallExpression(call)) {
    return false;
  }
  const index = call.arguments.findIndex((argument) => argument.pos === node.pos);
  const parameter = (await (await checker.getResolvedSignature(call))?.getParameters())?.[index];
  return parameter
    ? isLazyType(await checker.getTypeOfSymbolAtLocation(parameter, node), checker, lazy)
    : false;
}

async function isLazyType(type: Type, checker: Checker, lazy: LazyTypes): Promise<boolean> {
  const symbol = (await type.getAliasSymbol()) ?? (await type.getSymbol());
  if (symbol) {
    const { id } = await dereference(checker, symbol);
    if ([lazy.generator, lazy.options].some((canonical) => canonical?.id === id)) {
      return true;
    }
  }
  if (!type.isUnionType()) {
    return false;
  }
  for (const item of await type.getTypes()) {
    if (await isLazyType(item, checker, lazy)) {
      return true;
    }
  }
  return false;
}

function diagnostic(node: Node, message: string): string {
  const source = node.getSourceFile();
  const line = source.text.slice(0, node.getStart()).split("\n").length;
  return `${source.fileName}:${line}: ${message}`;
}

/** Only the canonical `@efkit/core` export, found by symbol identity through any alias. */
async function isServiceKey(
  call: CallExpression,
  checker: Checker,
  canonical: TypeSymbol | undefined,
): Promise<boolean> {
  if (!canonical || call.arguments.length !== 1) {
    return false;
  }
  const symbol = await checker.getSymbolAtLocation(call.expression);
  return symbol !== undefined && (await dereference(checker, symbol)).id === canonical.id;
}

async function tokenReference(
  argument: Node,
  checker: Checker,
): Promise<TokenReference | undefined> {
  if (isIdentifier(argument)) {
    const symbol = await checker.getResolvedSymbol(argument);
    return symbol && { reference: argument.text, symbol, binding: argument, namespaced: false };
  }
  if (
    isPropertyAccessExpression(argument) &&
    !argument.questionDotToken &&
    isIdentifier(argument.expression) &&
    isIdentifier(argument.name)
  ) {
    const symbol = await checker.getSymbolAtLocation(argument.name);
    return (
      symbol && {
        reference: argument.getText(),
        symbol,
        binding: argument.expression,
        namespaced: true,
      }
    );
  }
  return undefined;
}

/** A class declaration, or a `const Token = createToken(...)` through its statement, at the top level. */
async function declaredAtModuleLevel(symbol: TypeSymbol, source: SourceFile): Promise<boolean> {
  for (const handle of symbol.declarations ?? []) {
    const declaration = await handle.resolve();
    if (declaration === undefined) {
      continue;
    }
    const statement =
      declaration.kind === SyntaxKind.VariableDeclaration
        ? declaration.parent?.parent
        : declaration;
    if (
      statement !== undefined &&
      statement.parent?.kind === SyntaxKind.SourceFile &&
      statement.getSourceFile().fileName === source.fileName
    ) {
      return true;
    }
  }
  return false;
}

/** A `createToken` result: its type is an `ESSymbol` intersection, unlike a class instance. */
async function isSymbolToken(
  checker: Checker,
  symbol: TypeSymbol,
  location: Node,
): Promise<boolean> {
  const symbolType = async (candidate: Type): Promise<boolean> => {
    if (!candidate.isUnionType() && !candidate.isIntersectionType()) {
      return (candidate.flags & TypeFlags.ESSymbolLike) !== 0;
    }
    for (const item of await candidate.getTypes()) {
      if (await symbolType(item)) {
        return true;
      }
    }
    return false;
  };
  return symbolType(await checker.getTypeOfSymbolAtLocation(symbol, location));
}

function shadowed(call: CallExpression, reference: string, where: string): string {
  return diagnostic(
    call,
    `serviceKey token ${reference} is shadowed ${where}; read it in a use generator`,
  );
}

type ResolvedToken = { readonly token: TokenReference } | { readonly error: string };

/** The fact references the token beside the class, so it must reach the same class from there. */
async function resolveToken(
  call: CallExpression,
  checker: Checker,
  target: ClassDeclaration,
  source: SourceFile,
): Promise<ResolvedToken> {
  const token = await tokenReference(call.arguments[0]!, checker);
  const notAToken = (): ResolvedToken => ({
    error: diagnostic(
      call,
      "serviceKey requires a class, abstract class or symbol token from createToken; Effect keys are read in use generators",
    ),
  });
  if (!token) {
    return notAToken();
  }
  const resolved = await dereference(checker, token.symbol);
  if (
    !(resolved.flags & SymbolFlags.Class) &&
    !(await isSymbolToken(checker, resolved, call.arguments[0]!))
  ) {
    const module = await checker.resolveName(token.reference, SymbolFlags.Value, source);
    return module && (await dereference(checker, module)).flags & SymbolFlags.Class
      ? { error: shadowed(call, token.reference, "where it is read") }
      : notAToken();
  }
  const binding = await checker.getResolvedSymbol(token.binding);
  const imported = (symbol: TypeSymbol | undefined): boolean =>
    Boolean(symbol && symbol.flags & SymbolFlags.Alias);
  // `Token` names a module-level class or symbol token of this file, or an import; `Tokens.Token` needs the namespace import.
  const reachable = token.namespaced
    ? imported(binding)
    : imported(token.symbol) || (await declaredAtModuleLevel(token.symbol, source));
  if (!reachable) {
    return {
      error: diagnostic(
        call,
        `serviceKey token ${token.reference} must be a module-level class or symbol token, or an import; read it in a use generator`,
      ),
    };
  }
  const visible = await checker.resolveName(token.binding.text, SymbolFlags.Value, target);
  return !binding || !visible || visible.id !== binding.id
    ? { error: shadowed(call, token.reference, "where the class is declared") }
    : { token };
}

/** Where a method body needs its receiver: before its first statement, or before `}` when empty. */
function bodyStart(body: Block): number {
  return body.statements[0]?.getStart() ?? body.end - 1;
}

function isStatic(member: MethodDeclaration): boolean {
  return member.modifiers?.some((modifier) => modifier.kind === SyntaxKind.StaticKeyword) ?? false;
}

/** The body of a nested non-arrow function, whose `this` is not the instance. */
function nestedFunctionBody(node: Node): Block | undefined {
  if (isFunctionExpression(node)) {
    return node.body;
  }
  if (
    isFunctionDeclaration(node) ||
    isMethodDeclaration(node) ||
    isGetAccessorDeclaration(node) ||
    isSetAccessorDeclaration(node)
  ) {
    return node.body;
  }
  return undefined;
}

interface Receiver {
  /** `false` while `this` is the instance: the method body and arrow functions inside it. */
  readonly hoisted: boolean;
  readonly body: Block;
}

/**
 * Calls lexically inside instance-method bodies, at any depth. Parameter initialisers are
 * skipped: a receiver hoisted into the body is not in their scope.
 */
async function serviceUses(
  target: ClassDeclaration,
  checker: Checker,
  canonical: TypeSymbol,
  lazy: LazyTypes,
): Promise<{ readonly uses: ServiceUse[]; readonly hoists: readonly number[] }> {
  const source = target.getSourceFile();
  const uses: ServiceUse[] = [];
  const hoists = new Set<number>();
  const visit = async (node: Node, receiver: Receiver): Promise<void> => {
    // A nested class body, and a class expression, is not one of this class's instance methods.
    if (isClassDeclaration(node) || isClassExpression(node)) {
      return;
    }
    // A factory core runs keeps its reads to itself: they are resolved when the factory runs.
    if (
      useFactory(node) ||
      (isFunctionExpression(node) && (await lazyArgument(node, checker, lazy)))
    ) {
      return;
    }
    if (isCallExpression(node) && (await isServiceKey(node, checker, canonical))) {
      const resolved = await resolveToken(node, checker, target, source);
      uses.push({ position: node.end - 1, hoisted: receiver.hoisted, ...resolved });
      if (receiver.hoisted) {
        hoists.add(bodyStart(receiver.body));
      }
    }
    if (isArrowFunction(node)) {
      await visit(node.body, receiver);
      return;
    }
    const nested = nestedFunctionBody(node);
    if (nested) {
      await visit(nested, { hoisted: true, body: receiver.body });
      return;
    }
    for (const child of children(node)) {
      await visit(child, receiver);
    }
  };
  for (const member of target.members) {
    if (isMethodDeclaration(member) && member.body && !isStatic(member)) {
      await visit(member.body, { hoisted: false, body: member.body });
    }
  }
  return { uses, hoists: [...hoists] };
}

/** The `serviceKey` reads of a class's instance methods, or undefined when it has none. */
export async function serviceAccess(
  target: ClassDeclaration,
  checker: Checker,
  canonical: TypeSymbol | undefined,
  lazy: LazyTypes,
): Promise<ServiceAccess | undefined> {
  if (!canonical) {
    return undefined;
  }
  const { uses, hoists } = await serviceUses(target, checker, canonical, lazy);
  if (!uses.length) {
    return undefined;
  }
  uses.sort((left, right) => left.position - right.position);
  const calls = uses.map(({ position, hoisted }) => ({ position, hoisted }));
  for (const use of uses) {
    if ("error" in use) {
      return { tokens: [], calls, hoists, error: use.error };
    }
  }
  const tokens = new Map<number, string>();
  for (const use of uses) {
    if ("token" in use) {
      const { id } = await dereference(checker, use.token.symbol);
      if (!tokens.has(id)) {
        tokens.set(id, use.token.reference);
      }
    }
  }
  return { tokens: [...tokens.values()], calls, hoists };
}
