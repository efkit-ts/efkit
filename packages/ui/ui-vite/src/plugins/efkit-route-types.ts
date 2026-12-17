import type { Plugin, ResolvedConfig } from "vite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { sourceAliases } from "../lib/source-aliases.js";
import { projectPages } from "../services/project-pages.js";
import { routeTypes } from "../services/route-types.js";

/** What generating the route types did: the file, and whether its content is not what was there. */
export interface RouteTypesResult {
  readonly file: string;
  readonly changed: boolean;
}

/**
 * Writes the declaration file that registers the application's routes with the router, from the
 * `routes` of every `@UseUi(prefix, { routes })` (a glob or a RegExp) and what each page declares
 * in `@Page`, joined onto the prefix, so `useRouter().route` is the union of the application's routes. It is written when the build or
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
    const pages = projectPages(config.root, sourceAliases(config.root, options.app));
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
