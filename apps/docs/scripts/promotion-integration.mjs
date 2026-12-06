import { existsSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pathsOverlap } from "./paths-overlap.mjs";
import { verifyPromotionOutput } from "./verify-promotion-output.mjs";

function canonicalPath(path) {
  let current = resolve(path);
  const missing = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Cannot resolve path: ${path}`);
    }
    missing.unshift(basename(current));
    current = parent;
  }
  return resolve(realpathSync(current), ...missing);
}

export function promotionIntegration(slug, baseline) {
  return {
    name: "efkit-promotion-verification",
    hooks: {
      "astro:config:setup"({ command, config }) {
        if (command !== "build") {
          throw new Error("Promotion is supported only for a site build");
        }
        const source = realpathSync(baseline);
        if (!statSync(source).isDirectory()) {
          throw new Error("The promotion baseline must be a directory");
        }
        const output = canonicalPath(fileURLToPath(config.outDir));
        if (pathsOverlap(source, output)) {
          throw new Error("The promotion baseline and build output must not overlap");
        }
      },
      async "astro:build:done"({ dir }) {
        await verifyPromotionOutput(baseline, fileURLToPath(dir), slug);
      },
    },
  };
}
