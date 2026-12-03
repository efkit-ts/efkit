import type {
  Block,
  CallExpression,
  ClassDeclaration,
  Identifier,
  MethodDeclaration,
  Node,
  SourceFile,
} from "tsrs/ast";
import type { Checker, Symbol as TypeSymbol } from "tsrs/sync";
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
  isPropertyAccessExpression,
  isSetAccessorDeclaration,
} from "tsrs/ast";
import { SymbolFlags } from "tsrs/sync";
import type { ServiceAccess } from "../types/compiler.js";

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
function dereference(checker: Checker, symbol: TypeSymbol): TypeSymbol {
  return symbol.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

function diagnostic(node: Node, message: string): string {
  const source = node.getSourceFile();
  const line = source.text.slice(0, node.getStart()).split("\n").length;
  return `${source.fileName}:${line}: ${message}`;
}

/** Only the canonical `@effex/core` export, found by symbol identity through any alias. */
function isServiceKey(
  call: CallExpression,
  checker: Checker,
  canonical: TypeSymbol | undefined,
): boolean {
  if (!canonical || call.arguments.length !== 1) {
    return false;
  }
  const symbol = checker.getSymbolAtLocation(call.expression);
  return symbol !== undefined && dereference(checker, symbol).id === canonical.id;
}

function tokenReference(argument: Node, checker: Checker): TokenReference | undefined {
  if (isIdentifier(argument)) {
    const symbol = checker.getResolvedSymbol(argument);
    return symbol && { reference: argument.text, symbol, binding: argument, namespaced: false };
  }
  if (
    isPropertyAccessExpression(argument) &&
    !argument.questionDotToken &&
    isIdentifier(argument.expression) &&
    isIdentifier(argument.name)
  ) {
    const symbol = checker.getSymbolAtLocation(argument.name);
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

function declaredAtModuleLevel(symbol: TypeSymbol, source: SourceFile): boolean {
  return (symbol.declarations ?? []).some((handle) => {
    const declaration = handle.resolve();
    return (
      declaration !== undefined &&
      isClassDeclaration(declaration) &&
      declaration.parent?.kind === SyntaxKind.SourceFile &&
      declaration.getSourceFile().fileName === source.fileName
    );
  });
}

function shadowed(call: CallExpression, reference: string, where: string): string {
  return diagnostic(
    call,
    `serviceKey token ${reference} is shadowed ${where}; use a factory provider`,
  );
}

type ResolvedToken = { readonly token: TokenReference } | { readonly error: string };

/** The fact references the token beside the class, so it must reach the same class from there. */
function resolveToken(
  call: CallExpression,
  checker: Checker,
  target: ClassDeclaration,
  source: SourceFile,
): ResolvedToken {
  const token = tokenReference(call.arguments[0]!, checker);
  const notAClass = (): ResolvedToken => ({
    error: diagnostic(
      call,
      "serviceKey requires a class or abstract class token; use a factory provider",
    ),
  });
  if (!token) {
    return notAClass();
  }
  const resolved = dereference(checker, token.symbol);
  if (!(resolved.flags & SymbolFlags.Class)) {
    const module = checker.resolveName(token.reference, SymbolFlags.Value, source);
    return module && dereference(checker, module).flags & SymbolFlags.Class
      ? { error: shadowed(call, token.reference, "where it is read") }
      : notAClass();
  }
  const binding = checker.getResolvedSymbol(token.binding);
  const imported = (symbol: TypeSymbol | undefined): boolean =>
    Boolean(symbol && symbol.flags & SymbolFlags.Alias);
  // `Token` names a module-level class of this file or an import; `Tokens.Token` needs the namespace import.
  const reachable = token.namespaced
    ? imported(binding)
    : imported(token.symbol) || declaredAtModuleLevel(token.symbol, source);
  if (!reachable) {
    return {
      error: diagnostic(
        call,
        `serviceKey token ${token.reference} must be a module-level class or an import; use a factory provider`,
      ),
    };
  }
  const visible = checker.resolveName(token.binding.text, SymbolFlags.Value, target);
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
function serviceUses(
  target: ClassDeclaration,
  checker: Checker,
  canonical: TypeSymbol,
): { readonly uses: ServiceUse[]; readonly hoists: readonly number[] } {
  const source = target.getSourceFile();
  const uses: ServiceUse[] = [];
  const hoists = new Set<number>();
  const visit = (node: Node, receiver: Receiver): void => {
    // A nested class body, and a class expression, is not one of this class's instance methods.
    if (isClassDeclaration(node) || isClassExpression(node)) {
      return;
    }
    if (isCallExpression(node) && isServiceKey(node, checker, canonical)) {
      const resolved = resolveToken(node, checker, target, source);
      uses.push({ position: node.end - 1, hoisted: receiver.hoisted, ...resolved });
      if (receiver.hoisted) {
        hoists.add(bodyStart(receiver.body));
      }
    }
    if (isArrowFunction(node)) {
      visit(node.body, receiver);
      return;
    }
    const nested = nestedFunctionBody(node);
    if (nested) {
      visit(nested, { hoisted: true, body: receiver.body });
      return;
    }
    node.forEachChild((child) => {
      visit(child, receiver);
    });
  };
  for (const member of target.members) {
    if (isMethodDeclaration(member) && member.body && !isStatic(member)) {
      visit(member.body, { hoisted: false, body: member.body });
    }
  }
  return { uses, hoists: [...hoists] };
}

/** The `serviceKey` reads of a class's instance methods, or undefined when it has none. */
export function serviceAccess(
  target: ClassDeclaration,
  checker: Checker,
  canonical: TypeSymbol | undefined,
): ServiceAccess | undefined {
  if (!canonical) {
    return undefined;
  }
  const { uses, hoists } = serviceUses(target, checker, canonical);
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
      const id = dereference(checker, use.token.symbol).id;
      if (!tokens.has(id)) {
        tokens.set(id, use.token.reference);
      }
    }
  }
  return { tokens: [...tokens.values()], calls, hoists };
}
