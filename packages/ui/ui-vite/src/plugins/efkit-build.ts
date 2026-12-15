import type { Plugin } from "vite";
import { resolve } from "node:path";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { outDirs } from "../lib/out-dirs.js";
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
      const serverOnly = options.renderer.serverOnly ?? [];
      return {
        appType: "custom",
        ssr: { noExternal: [/^@efkit\//] },
        // One runtime of each, the application's: the packages it links must not bring their own.
        resolve: { dedupe: ["effect", ...(options.renderer.dedupe ?? [])] },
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
                input: {
                  client: options.client
                    ? resolve(root, options.client.slice(1))
                    : virtualIds.client,
                },
                // The server half of a package a component imports for its hooks stays out of the bundle.
                external: serverOnly.map((name) => new RegExp(`^${name.replace("/", "\\/")}`)),
                treeshake: {
                  moduleSideEffects: [
                    ...serverOnly.map((name) => ({
                      test: new RegExp(name.replace("/", "[\\\\/]")),
                      sideEffects: false,
                    })),
                    // Pure CommonJS that `@efkit/utils` imports for `format`, which the browser leaves unused.
                    { test: /node_modules[\\/]jmespath[\\/]/, sideEffects: false },
                  ],
                },
              },
            },
          },
          ssr: {
            build: {
              outDir: outDirs.server,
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
