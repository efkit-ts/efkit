import type { Plugin } from "vite";
import type { SyntaxNode } from "../syntax/index.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { packageOf } from "../lib/package-manifest.js";
import { decoratorSources } from "../services/decorator-sources.js";
import { stripServerDecorators } from "../services/strip-server-decorators.js";

const efkitScope = "@efkit/";

/** The package a bare import names: `@efkit/http` for `@efkit/http/x`, `ripple` for `ripple/server`. */
const packageName = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/**
 * Keeps the server out of the browser bundle, from what packages say about themselves in the
 * `efkit` field of their `package.json` (see `EfkitManifest`), not from a list kept here:
 *
 * - a package with a browser entry is imported through it, so `@efkit/ui-platform` is its
 *   `./client` entry, whose `@UseUi` records the routes and serves nothing;
 * - an `@efkit/*` package that does not say it runs in the browser is a server package, and the
 *   decorators imported from it (`@UseHttp`, `@OnMessage`…) are removed from the application's
 *   files, with the imports only they used, so what they register and import stays out;
 * - a decorator a package lists in `server` (`@UseLayer`) provides what only the server uses, so it
 *   is removed with the imports only it used;
 * - the `handle()` of a class marked with a decorator a package lists in `handlers` (`@Page`,
 *   `@Action`…) runs on the server only, so it is removed too, with the imports only it used;
 * - a dependency a package calls `pure` has no effect when nothing uses it.
 *
 * `serverOnly` and `browserSafe` of the plugin's options add to and override that, by package.
 */
export function efkitBrowser(options: ResolvedEfkitOptions): Plugin {
  const verdicts = new Map<string, boolean>();
  const handlers = new Map<string, readonly string[]>();
  const servers = new Map<string, readonly string[]>();
  return {
    name: "efkit:browser",
    enforce: "pre",
    async resolveId(source, importer, resolveOptions) {
      if (
        !importer ||
        source.startsWith(".") ||
        source.startsWith("/") ||
        source.startsWith("\0")
      ) {
        return undefined;
      }
      const client = this.environment.config.consumer === "client";
      const importing = packageOf(importer);
      const pure = importing?.efkit.pure?.includes(packageName(source)) ?? false;
      if (!client && !pure) {
        return undefined;
      }
      const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
      if (!resolved) {
        return undefined;
      }
      if (client && source === packageName(source) && !resolved.external) {
        const browser = packageOf(resolved.id)?.efkit.browser;
        if (typeof browser === "string") {
          return this.resolve(`${source}/${browser.replace(/^\.\//, "")}`, importer, {
            ...resolveOptions,
            skipSelf: true,
          });
        }
      }
      return pure && client ? { ...resolved, moduleSideEffects: false } : resolved;
    },
    transform: {
      filter: {
        id: { include: /\.[cm]?tsx?$/, exclude: [/node_modules/, /\.d\.[cm]?ts$/] },
        code: "@",
      },
      async handler(code, id) {
        if (this.environment.config.consumer !== "client") {
          return null;
        }
        try {
          const program = this.parse(code, { lang: "ts" }) as unknown as SyntaxNode;
          for (const source of decoratorSources(program)) {
            if (!handlers.has(source) && !source.startsWith(".") && !source.startsWith("/")) {
              const file = await this.resolve(source, id).then((found) => found?.id);
              const efkit = file ? packageOf(file)?.efkit : undefined;
              handlers.set(source, efkit?.handlers ?? []);
              servers.set(source, efkit?.server ?? []);
            }
            if (!verdicts.has(source)) {
              verdicts.set(
                source,
                await serverOnly(
                  source,
                  () => this.resolve(source, id).then((found) => found?.id),
                  options,
                ),
              );
            }
          }
          const stripped = stripServerDecorators(
            code,
            program,
            (source) => verdicts.get(source) ?? false,
            (source, name) => handlers.get(source)?.includes(name) ?? false,
            (source, name) => servers.get(source)?.includes(name) ?? false,
          );
          return stripped === undefined ? null : { code: stripped, map: null };
        } catch (error) {
          return this.error(`${id}: ${error instanceof Error ? error.message : String(error)}`);
        }
      },
    },
  };
}

/** Whether the decorators imported from `specifier` stay out of the browser build. */
async function serverOnly(
  specifier: string,
  resolve: () => Promise<string | undefined>,
  options: ResolvedEfkitOptions,
): Promise<boolean> {
  const name = packageName(specifier);
  if (options.browserSafe.includes(name)) {
    return false;
  }
  if (options.serverOnly.includes(name)) {
    return true;
  }
  if (!name.startsWith(efkitScope)) {
    return false;
  }
  const file = await resolve();
  const browser = file ? packageOf(file)?.efkit.browser : undefined;
  return browser === undefined || browser === false;
}
