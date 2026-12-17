import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";

/**
 * The `handle()` of every class marked with a decorator `isHandler` accepts, by the module and
 * the name it was imported under: the work only the server runs.
 */
export function handlerMethods(
  program: SyntaxNode,
  isHandler: (source: string, name: string) => boolean,
): SyntaxNode[] {
  const imported = new Map<string, { source: string; name: string }>();
  for (const statement of program.body as SyntaxNode[]) {
    if (statement.type === "ImportDeclaration" && statement.importKind !== "type") {
      for (const specifier of statement.specifiers as SyntaxNode[]) {
        if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") {
          imported.set(specifier.local.name, {
            source: statement.source.value,
            name: specifier.imported.name ?? specifier.imported.value,
          });
        }
      }
    }
  }
  const methods: SyntaxNode[] = [];
  walk(program, (node) => {
    if (node.type !== "ClassDeclaration" && node.type !== "ClassExpression") {
      return;
    }
    const marked = ((node.decorators ?? []) as SyntaxNode[]).some((decorator) => {
      const origin = imported.get(decoratorName(decorator.expression) ?? "");
      return origin !== undefined && isHandler(origin.source, origin.name);
    });
    if (marked) {
      for (const member of node.body.body as SyntaxNode[]) {
        if (
          member.type === "MethodDefinition" &&
          member.kind === "method" &&
          !member.static &&
          !member.computed &&
          member.key.name === "handle"
        ) {
          methods.push(member);
        }
      }
    }
  });
  return methods;
}
