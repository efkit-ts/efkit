import type { SourceEdit, SyntaxNode } from "../syntax/index.js";
import { walk } from "../syntax/index.js";
import { importedFrom } from "./imported-from.js";

export interface DiscoverRoutesInput {
  readonly source: string;
  readonly program: SyntaxNode;
  /** The files, as `/path/from/the/root`, whose path the pattern matches. */
  readonly files: (pattern: RegExp) => readonly string[];
}

export interface DiscoveredRoutes {
  readonly code: string;
  /** Whether a `RegExp` was resolved: a file added or removed changes the result. */
  readonly listsFiles: boolean;
}

/** The pattern of a `/regex/` literal or a `new RegExp("…", "…")` with literal arguments. */
function patternOf(node: SyntaxNode): RegExp | undefined {
  if (node.type === "Literal" && node.regex) {
    return new RegExp(node.regex.pattern, node.regex.flags);
  }
  if (node.type === "NewExpression" && node.callee?.name === "RegExp") {
    const [pattern, flags] = node.arguments as SyntaxNode[];
    if (pattern?.type === "Literal" && typeof pattern.value === "string") {
      return new RegExp(pattern.value, typeof flags?.value === "string" ? flags.value : undefined);
    }
  }
  return undefined;
}

const keyName = (property: SyntaxNode): string | undefined =>
  property.key?.type === "Identifier" ? property.key.name : property.key?.value;

/**
 * Replaces the `routes` of `@UseUi({ routes })` given as a glob or a RegExp with the namespaces of
 * the files it finds, which `@UseUi` takes the pages and layouts from. A glob is left to
 * `import.meta.glob`, which reads it relative to the file or from the project root, as Vite does
 * everywhere; a RegExp is tested against each file's path from the root, so it imports them by name.
 */
export function discoverRoutes(input: DiscoverRoutesInput): DiscoveredRoutes | undefined {
  const { source, program, files } = input;
  const sources = importedFrom(program);
  const edits: SourceEdit[] = [];
  const imports: string[] = [];
  let listsFiles = false;
  walk(program, (node) => {
    if (
      node.type !== "CallExpression" ||
      node.callee?.type !== "Identifier" ||
      node.callee.name !== "UseUi" ||
      sources.get("UseUi") !== "@efkit/ui-platform"
    ) {
      return;
    }
    const options = node.arguments?.[0] as SyntaxNode | undefined;
    if (options?.type !== "ObjectExpression") {
      return false;
    }
    const routes = (options.properties as SyntaxNode[]).find(
      (property) => property.type === "Property" && keyName(property) === "routes",
    );
    const value = routes?.value as SyntaxNode | undefined;
    if (!value) {
      return false;
    }
    if (value.type === "Literal" && typeof value.value === "string") {
      edits.push({
        start: value.start,
        end: value.end,
        text: `Object.values(import.meta.glob(${JSON.stringify(value.value)}, { eager: true }))`,
      });
      return false;
    }
    const pattern = patternOf(value);
    if (pattern) {
      listsFiles = true;
      const names = files(pattern).map((file) => {
        const name = `__efkitRoutes${imports.length}`;
        imports.push(`import * as ${name} from ${JSON.stringify(file)};`);
        return name;
      });
      edits.push({ start: value.start, end: value.end, text: `[${names.join(", ")}]` });
    }
    return false;
  });
  if (edits.length === 0) {
    return undefined;
  }
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  return { code: `${imports.join("\n")}${imports.length > 0 ? "\n" : ""}${code}`, listsFiles };
}
