import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config.js";

/**
 * The package test directories `pnpm test:bun` runs: the packages that never name an adapter and
 * the socket-binding suites. `pnpm test:bun:integration` keeps the base selection instead, every
 * `*.integration.test.ts` under `packages/`.
 */
const areas = [
  "packages/core/app/test",
  "packages/core/core/test",
  "packages/core/event-bus/test",
  "packages/core/events/test",
  "packages/core/utils/test",
  "packages/cli/cli/test",
  "packages/extensions/apidocs/test",
  "packages/extensions/change-tracker/test",
  "packages/extensions/client/test",
  "packages/extensions/client-fetch/test",
  "packages/extensions/drizzle/test",
  "packages/extensions/feature/test",
  "packages/extensions/rest/test",
  "packages/extensions/state-machine/test",
  "packages/extensions/upload/test",
  "packages/file-storage/storage/test",
  "packages/graphql/graphql/test",
  "packages/graphql/graphql-yoga/test",
  "packages/messaging/messaging/test",
  "packages/observability/health/test",
  "packages/observability/logger/test",
  "packages/resilience/cache/test",
  "packages/resilience/rate-limit/test",
  "packages/resilience/retry/test",
  "packages/rpc/rpc/test",
  "packages/rpc/rpc-jsonrpc/test",
  "packages/rpc/rpc-trpc/test",
  "packages/tasks/tasks/test",
];

const platformNode = fileURLToPath(new URL("./scripts/bun/platform-node.ts", import.meta.url));
const integration = process.env.EFKIT_TEST_INTEGRATION === "1";

// Runs under Bun with Bun's platform services in place of Node's, so the adapter-neutral
// packages are proven against the Bun platform and not only against Bun's Node compatibility.
// Only the unit project runs: the Ripple projects need the Ripple compiler plugin on Node.
const projects = (base.test?.projects ?? [])
  .filter((project) => (project as { test?: { name?: string } }).test?.name === "unit")
  .map((project) => {
    const merged = mergeConfig(
      project as Record<string, unknown>,
      defineConfig({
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
    ) as { test: Record<string, unknown> };
    // mergeConfig concatenates arrays, so the area list replaces `include` afterwards.
    return integration
      ? merged
      : {
          ...merged,
          test: { ...merged.test, include: areas.map((area) => `${area}/**/*.test.{ts,tsx}`) },
        };
  });

export default defineConfig({ test: { projects } });
