import type { SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";

/** Where a name a page imports comes from: the module, and what it takes from it. */
export interface RouteImport {
  readonly specifier: string;
  /** The exported name, `"default"` or `"*"` for the namespace. */
  readonly imported: string;
}

/** The route a `@Page` declares: a path, or an expression naming an `effect/ui` Route. */
export type PageRoute =
  | { readonly path: string }
  | {
      /** The expression as written, such as `DashboardRoute.routes.Dashboard`. */
      readonly expression: string;
      /** The name the expression starts with, and where the page imports it from. */
      readonly root: string;
      readonly from: RouteImport;
    };

/** What each name a module imports is, by its local name. */
function importsOf(program: SyntaxNode): Map<string, RouteImport> {
  const imports = new Map<string, RouteImport>();
  for (const statement of program.body as SyntaxNode[]) {
    if (statement.type !== "ImportDeclaration") {
      continue;
    }
    for (const specifier of statement.specifiers as SyntaxNode[]) {
      let imported: string;
      if (specifier.type === "ImportDefaultSpecifier") {
        imported = "default";
      } else if (specifier.type === "ImportNamespaceSpecifier") {
        imported = "*";
      } else {
        imported = specifier.imported.name ?? specifier.imported.value;
      }
      imports.set(specifier.local.name, { specifier: statement.source.value, imported });
    }
  }
  return imports;
}

/** The leftmost name of `a.b.c`, or of `a`. */
function rootOf(node: SyntaxNode): string | undefined {
  let current = node;
  while (current.type === "MemberExpression") {
    current = current.object as SyntaxNode;
  }
  return current.type === "Identifier" ? current.name : undefined;
}

const isPath = (node: SyntaxNode | undefined): node is SyntaxNode & { value: string } =>
  node?.type === "Literal" && typeof node.value === "string";

/**
 * The route of each `@Page` in a module, as the page wrote it: a path (`"/users/:id"`, or the
 * `path` of its options) or an expression naming an `effect/ui` Route that the module imports.
 * A route the module defines itself cannot be named from another file and is left out.
 */
export function pageRoutes(source: string, program: SyntaxNode): PageRoute[] {
  const imports = importsOf(program);
  const routes: PageRoute[] = [];
  walk(program, (node) => {
    if (
      node.type !== "CallExpression" ||
      node.callee?.type !== "Identifier" ||
      node.callee.name !== "Page" ||
      imports.get("Page")?.specifier !== "@efkit/ui-platform"
    ) {
      return;
    }
    const route = node.arguments?.[1] as SyntaxNode | undefined;
    if (isPath(route)) {
      routes.push({ path: route.value });
    } else if (route?.type === "ObjectExpression") {
      const path = (route.properties as SyntaxNode[]).find(
        (property) => property.key?.name === "path" || property.key?.value === "path",
      );
      if (isPath(path?.value as SyntaxNode | undefined)) {
        routes.push({ path: (path!.value as SyntaxNode & { value: string }).value });
      }
    } else if (route) {
      const root = rootOf(route);
      const from = root === undefined ? undefined : imports.get(root);
      if (root !== undefined && from) {
        routes.push({ expression: source.slice(route.start, route.end), root, from });
      }
    }
    return false;
  });
  return routes;
}
