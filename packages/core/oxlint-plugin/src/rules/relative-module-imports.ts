import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { fileInfo } from "../architecture/file-info.js";

function parentTraversals(specifier: string): number {
  if (!specifier.startsWith(".")) {
    return 0;
  }
  return specifier.split(/[\\/]/).filter((segment) => segment === "..").length;
}

export default defineRule({
  meta: {
    type: "suggestion",
    schema: [
      {
        type: "object",
        properties: { root: { type: "string" }, modules: { type: "string" } },
        additionalProperties: false,
      },
    ],
    messages: {
      alias:
        "'{{specifier}}' climbs more than two directories; use an alias such as @modules/... or @shared/... instead.",
    },
  },
  createOnce(context) {
    let active = false;
    const check = (node: ESTree.Node, specifier: string) => {
      if (!active || parentTraversals(specifier) <= 2) {
        return;
      }
      context.report({ node, messageId: "alias", data: { specifier } });
    };
    return {
      Program() {
        const options = (context.options[0] ?? {}) as { root?: string };
        active = fileInfo(context.filename, options.root ?? "src") !== undefined;
      },
      ImportDeclaration(node) {
        check(node.source, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          check(node.source, node.source.value);
        }
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value);
      },
      ImportExpression(node) {
        if (node.source.type === "Literal" && typeof node.source.value === "string") {
          check(node.source, node.source.value);
        }
      },
    };
  },
});
