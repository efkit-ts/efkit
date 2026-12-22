import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { PageFileRoutes } from "./route-types.js";
import { globRegExp } from "../lib/glob-regexp.js";
import { joinPath } from "../lib/join-path.js";
import { listSourceFiles } from "../lib/list-source-files.js";
import { rootGlob } from "../lib/root-glob.js";
import { pageRoutes } from "./page-routes.js";
import { patternOf } from "./pattern-of.js";
import { routesOptions } from "./routes-option.js";

const parse = (source: string): SyntaxNode => {
  const result = parseSync("file.ts", source, { lang: "ts", preserveParens: false });
  if (result.errors.length > 0) {
    throw new SyntaxError(result.errors.map((error) => error.message).join("\n"));
  }
  return result.program as unknown as SyntaxNode;
};

/**
 * The pages of every `@UseUi(prefix, { routes })` under `root`, whichever module holds it: a glob
 * is read relative to that module, and each page's path is joined onto the module's prefix.
 * A `Route` expression is left as it is, since only the prefix `/` can name one.
 */
export function projectPages(
  root: string,
  aliases: Record<string, string>,
  modules = listSourceFiles(root, /.*/),
): PageFileRoutes[] {
  const pages: PageFileRoutes[] = [];
  for (const module of modules) {
    const source = readFileSync(join(root, module), "utf8");
    if (!source.includes("UseUi(")) {
      continue;
    }
    for (const { routes, prefix } of routesOptions(parse(source))) {
      const pattern =
        routes.type === "Literal" && typeof routes.value === "string"
          ? globRegExp(rootGlob(routes.value, module, aliases, root))
          : patternOf(routes);
      if (!pattern) {
        continue;
      }
      if (prefix === undefined) {
        throw new Error(`${module}: the prefix of @UseUi must be a string literal`);
      }
      for (const file of listSourceFiles(root, pattern)) {
        const page = readFileSync(join(root, file), "utf8");
        pages.push({
          file: join(root, file),
          routes: pageRoutes(page, parse(page)).map((route) =>
            "path" in route ? { path: joinPath(prefix, route.path) } : route,
          ),
        });
      }
    }
  }
  return pages;
}
