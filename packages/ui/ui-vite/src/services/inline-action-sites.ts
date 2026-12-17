import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";

type InlineActionKind = "useDispatcher" | "useServerAction";

export interface InlineActionSite {
  readonly kind: InlineActionKind;
  /** The call of the hook. */
  readonly node: SyntaxNode;
  /** The nodes from the program down to the call. */
  readonly parents: readonly SyntaxNode[];
}

/** The hooks a module imports, by the name it gives them, whatever the alias. */
function importedHooks(
  program: SyntaxNode,
  sources: ReadonlySet<string>,
): Map<string, InlineActionKind> {
  const hooks = new Map<string, InlineActionKind>();
  for (const declaration of program.body as SyntaxNode[]) {
    if (declaration.type !== "ImportDeclaration" || !sources.has(declaration.source.value)) {
      continue;
    }
    for (const specifier of declaration.specifiers as SyntaxNode[]) {
      const imported = specifier.imported?.name ?? specifier.imported?.value;
      if (
        specifier.type === "ImportSpecifier" &&
        (imported === "useDispatcher" || imported === "useServerAction")
      ) {
        hooks.set(specifier.local.name, imported);
      }
    }
  }
  return hooks;
}

/**
 * The calls of `useDispatcher` and `useServerAction` in a component file, in source order, when
 * the file imports them from one of `sources`: the modules the renderer exports its hooks from.
 */
export function inlineActionSites(
  program: SyntaxNode,
  sources: ReadonlySet<string>,
): InlineActionSite[] {
  const hooks = importedHooks(program, sources);
  const sites: InlineActionSite[] = [];
  if (hooks.size === 0) {
    return sites;
  }
  walk(program, (node, parents) => {
    const kind = node.type === "CallExpression" ? hooks.get(node.callee.name) : undefined;
    if (!kind || node.callee.type !== "Identifier") {
      return;
    }
    sites.push({ kind, node, parents });
    // A server function's body is the server's: a hook inside it is not a call of the component.
    return false;
  });
  return sites;
}
