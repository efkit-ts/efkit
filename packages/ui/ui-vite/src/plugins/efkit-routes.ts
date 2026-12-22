import type { Plugin, ResolvedConfig, ViteDevServer } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { listSourceFiles } from "../lib/list-source-files.js";
import { rootUrl } from "../lib/root-url.js";
import { sourceLang } from "../lib/source-lang.js";
import { discoverRoutes } from "../services/discover-routes.js";

/**
 * Finds the pages and layouts for `@UseUi("/", { routes: "./pages/**" })` and `@UseUi("/", { routes: /\.pages\.ts$/ })`,
 * in the server and in the browser build alike, so a module lists nothing by hand. A RegExp
 * never finds the module that holds it, the server entry or the application's root module.
 */
export function efkitRoutes(options: Pick<ResolvedEfkitOptions, "main" | "app">): Plugin {
  let config: ResolvedConfig;
  /** The modules whose result lists files by a RegExp: a file added or removed changes them. */
  const listing = new Set<string>();
  return {
    name: "efkit:routes",
    enforce: "pre",
    configResolved(resolved) {
      config = resolved;
    },
    configureServer(server: ViteDevServer) {
      const changed = () => {
        for (const id of listing) {
          for (const environment of Object.values(server.environments)) {
            const module = environment.moduleGraph.getModuleById(id);
            if (module) {
              environment.moduleGraph.invalidateModule(module);
            }
          }
        }
      };
      server.watcher.on("add", changed).on("unlink", changed);
    },
    transform: {
      filter: {
        id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] },
        code: "UseUi",
      },
      handler(code, id) {
        try {
          const found = discoverRoutes({
            source: code,
            program: this.parse(code, { lang: sourceLang(id) }) as unknown as SyntaxNode,
            files: (pattern) => {
              const own = new Set([options.main, options.app, rootUrl(config.root, id)]);
              return listSourceFiles(config.root, pattern).filter((file) => !own.has(file));
            },
          });
          if (!found) {
            return null;
          }
          if (found.listsFiles) {
            listing.add(id);
          }
          return { code: found.code, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}
