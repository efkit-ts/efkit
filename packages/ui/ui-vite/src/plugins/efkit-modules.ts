import type { Plugin, ResolvedConfig } from "vite";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { ManifestChunk } from "../lib/manifest-assets.js";
import type { ResolvedEfkitOptions } from "../types/efkit-options.js";
import { assetsModule } from "../lib/assets-module.js";
import { clientEntry } from "../lib/client-entry.js";
import { manifestAssets } from "../lib/manifest-assets.js";
import { outDirs } from "../lib/out-dirs.js";
import { virtualIds } from "../lib/virtual-ids.js";

/** The URL the browser entry is served from in development. */
const devClientUrl = (options: ResolvedEfkitOptions) =>
  options.client ?? `/@id/${virtualIds.client}`;

/** The generated modules: the browser entry, and the assets a layout's `<head>` links. */
export function efkitModules(options: ResolvedEfkitOptions): Plugin {
  let config: ResolvedConfig;
  return {
    name: "efkit:modules",
    configResolved(resolved) {
      config = resolved;
    },
    resolveId(id) {
      return id === virtualIds.client || id === virtualIds.assets ? id : undefined;
    },
    load(id) {
      if (id === virtualIds.client) {
        return clientEntry(options, config.command === "serve");
      }
      if (id !== virtualIds.assets) {
        return undefined;
      }
      if (config.command === "serve") {
        return assetsModule({
          scripts: ["/@vite/client", devClientUrl(options)],
          styles: options.styles,
        });
      }
      // The browser build is the one that makes the manifest; it renders no head of its own.
      if (this.environment.name === "client") {
        return assetsModule({ scripts: [], styles: [] });
      }
      const path = resolve(config.root, outDirs.client, ".vite/manifest.json");
      const manifest = JSON.parse(readFileSync(path, "utf8")) as Record<string, ManifestChunk>;
      this.addWatchFile(path);
      return assetsModule({
        ...manifestAssets(manifest, config.base),
        clientDir: relative(outDirs.server, outDirs.client),
      });
    },
  };
}
