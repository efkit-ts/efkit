import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { decoratorName } from "./decorator-name.js";
import { importedNames } from "./imported-names.js";

/**
 * The `handle()` of every class that carries a decorator of an `@efkit/*` package: the browser
 * never dispatches an event, so what a handler does stays on the server.
 */
export function handlerMethods(program: SyntaxNode): SyntaxNode[] {
  const imported = importedNames(program);
  const methods: SyntaxNode[] = [];
  walk(program, (node) => {
    if (node.type !== "ClassDeclaration" && node.type !== "ClassExpression") {
      return;
    }
    const marked = ((node.decorators ?? []) as SyntaxNode[]).some((decorator) =>
      imported.get(decoratorName(decorator.expression) ?? "")?.source.startsWith("@efkit/"),
    );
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
