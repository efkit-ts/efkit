import type { SourceEdit, SyntaxNode } from "../syntax/index.js";
import { patternOf } from "./pattern-of.js";
import { routesOptions } from "./routes-option.js";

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

/**
 * Replaces the `routes` of `@UseUi(prefix, { routes })` given as a glob or a RegExp with the namespaces of
 * the files it finds, which `@UseUi` takes the pages and layouts from. A glob is left to
 * `import.meta.glob`, which reads it relative to the file or from the project root, as Vite does
 * everywhere; a RegExp is tested against each file's path from the root, so it imports them by name.
 */
export function discoverRoutes(input: DiscoverRoutesInput): DiscoveredRoutes | undefined {
  const { source, program, files } = input;
  const edits: SourceEdit[] = [];
  const imports: string[] = [];
  let listsFiles = false;
  for (const { routes: value } of routesOptions(program)) {
    if (value.type === "Literal" && typeof value.value === "string") {
      edits.push({
        start: value.start,
        end: value.end,
        text: `Object.values(import.meta.glob(${JSON.stringify(value.value)}, { eager: true }))`,
      });
      continue;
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
  }
  if (edits.length === 0) {
    return undefined;
  }
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  return { code: `${imports.join("\n")}${imports.length > 0 ? "\n" : ""}${code}`, listsFiles };
}
