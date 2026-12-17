import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";
import { importedNames } from "./imported-names.js";

/**
 * The `handle()` of every class marked with a decorator `isHandler` accepts, by the module and
 * the name it was imported under: the work only the server runs.
 */
export function handlerMethods(
  program: SyntaxNode,
  isHandler: (source: string, name: string) => boolean,
): SyntaxNode[] {
  const imported = importedNames(program);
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
