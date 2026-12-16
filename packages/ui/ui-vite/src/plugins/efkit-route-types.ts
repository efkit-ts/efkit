import type { Plugin, ResolvedConfig } from "vite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { parseAst } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { globRegExp } from "../lib/glob-regexp.js";
import { listSourceFiles } from "../lib/list-source-files.js";
import { sourceAliases } from "../lib/source-aliases.js";
import { pageRoutes } from "../services/page-routes.js";
import { patternOf } from "../services/pattern-of.js";
import { routeTypes } from "../services/route-types.js";
import { routesOptions } from "../services/routes-option.js";

/** The glob as an address from the root: relative to the root module, from the root, or by an alias. */
function rootGlob(glob: string, app: string, aliases: Record<string, string>, root: string) {
  const alias = Object.keys(aliases).find((name) => glob.startsWith(`${name}/`));
  if (alias) {
    const folder = relative(root, aliases[alias]!).split(sep).join("/");
    return `/${posix.join(folder, glob.slice(alias.length + 1))}`;
  }
  return glob.startsWith("/") ? glob : posix.join(posix.dirname(app), glob);
}

/** What generating the route types did: the file, and whether its content is not what was there. */
export interface RouteTypesResult {
  readonly file: string;
  readonly changed: boolean;
}

/**
 * Writes the declaration file that registers the application's routes with the router, from the
 * `routes` of its `@UseUi` (a glob or a RegExp) and what each page declares in `@Page`, so
 * `useRouter().route` is the union of the application's routes. It is written when the build or
 * the dev server starts, and again when a file is added, removed or changed.
 */
export function efkitRouteTypes(options: ResolvedEfkitOptions): Plugin {
  let config: ResolvedConfig;
  /** The absolute path of a root-relative address. */
  const absolute = (address: string) => join(config.root, address);
  /** Writes the file when its content changed; with `check`, only says whether it would. */
  const generate = (check = false): RouteTypesResult | undefined => {
    if (options.routeTypes === undefined || !existsSync(absolute(options.app))) {
      return undefined;
    }
    const app = readFileSync(absolute(options.app), "utf8");
    const aliases = sourceAliases(config.root, options.app);
    const files = routesOptions(parseAst(app, { lang: "ts" }) as unknown as SyntaxNode).flatMap(
      (value) => {
        const pattern =
          value.type === "Literal" && typeof value.value === "string"
            ? globRegExp(rootGlob(value.value, options.app, aliases, config.root))
            : patternOf(value);
        return pattern ? listSourceFiles(config.root, pattern) : [];
      },
    );
    const pages = files.map((file) => {
      const source = readFileSync(absolute(file), "utf8");
      return {
        file: absolute(file),
        routes: pageRoutes(source, parseAst(source, { lang: "ts" }) as unknown as SyntaxNode),
      };
    });
    const out = absolute(options.routeTypes);
    const content = routeTypes(pages, out, `${options.renderer.runtime}/router`);
    const changed = !existsSync(out) || readFileSync(out, "utf8") !== content;
    if (changed && !check) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, content);
    }
    return { file: out, changed };
  };
  return {
    name: "efkit:route-types",
    api: { generate },
    configResolved(resolved) {
      config = resolved;
    },
    buildStart() {
      // The browser and the server builds both start here; one write is enough.
      if (this.environment.name === "client" || config.command === "serve") {
        generate();
      }
    },
    configureServer(server) {
      const regenerate = (file: string) => {
        if (/\.[cm]?[jt]sx?$/.test(file) && !file.endsWith(".d.ts") && !file.endsWith(".gen.ts")) {
          generate();
        }
      };
      server.watcher.on("add", regenerate).on("unlink", regenerate).on("change", regenerate);
    },
  };
}
