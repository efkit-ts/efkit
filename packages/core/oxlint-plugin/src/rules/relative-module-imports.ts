import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";
import { fileInfo } from "../architecture/file-info.js";
import { resolveImport } from "../architecture/resolve-import.js";

/** The module a path under the modules folder belongs to: `modules/users/pages/a.ts` is `users`. */
function moduleOf(path: string, folder: string): string | undefined {
  const [first, name, ...rest] = path.split("/");
  return first === folder && name && rest.length > 0 ? name : undefined;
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
      relative:
        "'{{specifier}}' is a file of the same module; import it with a relative path, and keep the alias for other places.",
    },
  },
  createOnce(context) {
    let resolve: ReturnType<typeof resolveImport> | undefined;
    let own: string | undefined;
    let folder = "modules";
    const check = (node: ESTree.Node, specifier: string) => {
      if (!resolve || !own || specifier.startsWith(".") || specifier.startsWith("/")) {
        return;
      }
      const target = resolve(specifier);
      if (target.kind !== "local") {
        return;
      }
      if (target.targets.some((path) => moduleOf(path, folder) === own)) {
        context.report({ node, messageId: "relative", data: { specifier } });
      }
    };
    return {
      Program() {
        const options = (context.options[0] ?? {}) as { root?: string; modules?: string };
        folder = options.modules ?? "modules";
        const info = fileInfo(context.filename, options.root ?? "src");
        own = info && moduleOf(info.path, folder);
        resolve = info && own ? resolveImport(context.filename, info.root) : undefined;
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
