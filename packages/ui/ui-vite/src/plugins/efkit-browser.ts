import type { Plugin } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { browserEntries } from "../lib/browser-entries.js";
import { serverPackages } from "../lib/server-packages.js";
import { stripServerDecorators } from "../services/strip-server-decorators.js";

/**
 * Keeps the server out of the browser bundle: the browser reads the module graph of the pages,
 * not the HTTP and event wiring around them, so those decorators are removed from the
 * application's own files in the browser build, with the imports only they used. The platform's
 * own entry is replaced by its browser one.
 */
export function efkitBrowser(options: ResolvedEfkitOptions): Plugin {
  const packages = [...serverPackages, ...options.serverOnly];
  const entries: Readonly<Record<string, string>> = {
    ...browserEntries,
    ...options.renderer.browser,
  };
  return {
    name: "efkit:browser",
    enforce: "pre",
    // The platform's declarations without the server behind them: the browser serves nothing.
    resolveId(source, importer, options) {
      const entry = Object.hasOwn(entries, source) ? entries[source] : undefined;
      return entry !== undefined && this.environment.config.consumer === "client"
        ? this.resolve(entry, importer, { ...options, skipSelf: true })
        : undefined;
    },
    transform: {
      filter: {
        id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] },
        code: "@",
      },
      handler(code, id) {
        if (this.environment.config.consumer !== "client") {
          return null;
        }
        try {
          const stripped = stripServerDecorators(
            code,
            this.parse(code, { lang: "ts" }) as unknown as SyntaxNode,
            packages,
          );
          return stripped === undefined ? null : { code: stripped, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}
