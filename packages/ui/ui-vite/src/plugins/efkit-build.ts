import type { Plugin } from "vite";
import { resolve } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { outDirs } from "../lib/out-dirs.js";
import { sourceAliases } from "../lib/source-aliases.js";
import { virtualIds } from "../lib/virtual-ids.js";

/**
 * The shape of an Efkit UI application: a browser build with a manifest, then the server build
 * from `main`, which reads that manifest; `vite build` makes both, in that order.
 */
export function efkitBuild(options: ResolvedEfkitOptions): Plugin {
  return {
    name: "efkit:build",
    config(user) {
      const root = user.root ?? process.cwd();
      return {
        appType: "custom",
        // Every imported file is a file in the build, as an image written as a path expects.
        ...(user.build?.assetsInlineLimit === undefined ? { build: { assetsInlineLimit: 0 } } : {}),
        // Bundle the packages whose module graphs dominate cold start: resolving and loading hundreds of
        // external Effect modules takes longer than parsing the one server bundle they become. Ripple's
        // server runtime is included too; React apps do not import it.
        ssr: { noExternal: [/^@efkit\//, /^effect(\/|$)/, /^@effect\//, /^ripple(\/|$)/] },
        // One runtime of each, the application's: the packages it links must not bring their own.
        resolve: {
          dedupe: ["effect", ...(options.renderer.dedupe ?? [])],
          alias: sourceAliases(root, options.app),
        },
        builder: {
          async buildApp(builder) {
            await builder.build(builder.environments.client!);
            await builder.build(builder.environments.ssr!);
          },
        },
        environments: {
          client: {
            build: {
              outDir: outDirs.client,
              manifest: true,
              rollupOptions: {
                input: { client: virtualIds.client },
              },
            },
          },
          ssr: {
            build: {
              outDir: outDirs.server,
              minify: true,
              // The browser build carries `public/`; the server serves it from there.
              copyPublicDir: false,
              rollupOptions: {
                input: { main: resolve(root, options.main.slice(1)) },
                output: { entryFileNames: "[name].js" },
              },
            },
          },
        },
      };
    },
  };
}
