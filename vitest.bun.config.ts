import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.js";

// Runs under Bun with Bun's platform services in place of Node's, so the adapter-neutral
// packages are proven against the Bun platform and not only against Bun's Node compatibility.
export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: [
        {
          // Only the main entry, so the replacement can reach the real adapter's subpaths.
          find: /^@effect\/platform-node$/,
          replacement: fileURLToPath(new URL("./scripts/bun/platform-node.ts", import.meta.url)),
        },
      ],
    },
  }),
);
