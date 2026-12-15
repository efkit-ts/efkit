import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.js";

const platformNode = fileURLToPath(new URL("./scripts/bun/platform-node.ts", import.meta.url));
const projects = (base.test?.projects ?? []).map((project) =>
  mergeConfig(project as Record<string, unknown>, {
    resolve: {
      alias: [
        {
          // Only the main entry, so the replacement can reach the real adapter's subpaths.
          find: /^@effect\/platform-node$/,
          replacement: platformNode,
        },
      ],
    },
  }),
);

// Runs under Bun with Bun's platform services in place of Node's, so the adapter-neutral
// packages are proven against the Bun platform and not only against Bun's Node compatibility.
export default defineConfig({ test: { projects } });
