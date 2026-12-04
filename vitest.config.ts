import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { tsrsTransform } from "./packages/compiler/src/compiler/tsrs-transform.js";

export default defineConfig({
  plugins: [tsrsTransform()],
  resolve: {
    alias: [
      {
        find: /^graphql$/,
        replacement: fileURLToPath(
          new URL("./packages/graphql/node_modules/graphql/index.js", import.meta.url),
        ),
      },
      ...[
        "client-fetch",
        "client-grpc",
        "client-kafka",
        "graphql-yoga",
        "graphql-apollo",
        "graphql",
        "client",
        "rpc-trpc",
        "rpc",
        "messaging-socketio",
      ].map((name) => ({
        find: `@effex/${name}`,
        replacement: fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url)),
      })),
      {
        find: "@effex/utils",
        replacement: fileURLToPath(new URL("./packages/utils/src/index.ts", import.meta.url)),
      },
      {
        find: /^@effex\/app\/(.+)$/,
        replacement: fileURLToPath(new URL("./packages/app/src/$1.ts", import.meta.url)),
      },
      {
        find: "@effex/app",
        replacement: fileURLToPath(new URL("./packages/app/src/index.ts", import.meta.url)),
      },
      {
        find: /^@effex\/core\/(.+)$/,
        replacement: fileURLToPath(new URL("./packages/core/src/$1.ts", import.meta.url)),
      },
      {
        find: "@effex/core",
        replacement: fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/logger-pino",
        replacement: fileURLToPath(new URL("./packages/logger-pino/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/logger-consola",
        replacement: fileURLToPath(
          new URL("./packages/logger-consola/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/logger",
        replacement: fileURLToPath(new URL("./packages/logger/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/retry",
        replacement: fileURLToPath(new URL("./packages/retry/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/rate-limit",
        replacement: fileURLToPath(new URL("./packages/rate-limit/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/cache-redis",
        replacement: fileURLToPath(new URL("./packages/cache-redis/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/cache",
        replacement: fileURLToPath(new URL("./packages/cache/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/mikro-orm",
        replacement: fileURLToPath(new URL("./packages/mikro-orm/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/health",
        replacement: fileURLToPath(new URL("./packages/health/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/events/chain",
        replacement: fileURLToPath(new URL("./packages/events/src/chain.ts", import.meta.url)),
      },
      {
        find: "@effex/events",
        replacement: fileURLToPath(new URL("./packages/events/src/index.ts", import.meta.url)),
      },
      {
        find: /^@effex\/schema\/(http|ws|messaging|cli|grpc|tasks)$/,
        replacement: fileURLToPath(
          new URL("./packages/schema/src/events/$1/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/schema",
        replacement: fileURLToPath(new URL("./packages/schema/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/schema-cli",
        replacement: fileURLToPath(new URL("./packages/schema-cli/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/http",
        replacement: fileURLToPath(new URL("./packages/http/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/rpc-grpc",
        replacement: fileURLToPath(new URL("./packages/rpc-grpc/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/cli",
        replacement: fileURLToPath(new URL("./packages/cli/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/tasks-bullmq",
        replacement: fileURLToPath(
          new URL("./packages/tasks-bullmq/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/tasks-agenda",
        replacement: fileURLToPath(
          new URL("./packages/tasks-agenda/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/tasks",
        replacement: fileURLToPath(new URL("./packages/tasks/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/messaging-ws",
        replacement: fileURLToPath(
          new URL("./packages/messaging-ws/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/messaging-kafka",
        replacement: fileURLToPath(
          new URL("./packages/messaging-kafka/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@effex/messaging",
        replacement: fileURLToPath(new URL("./packages/messaging/src/index.ts", import.meta.url)),
      },
      {
        find: "@effex/http-uws",
        replacement: fileURLToPath(new URL("./packages/http-uws/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: [
      "packages/**/*.test.ts",
      "apps/effex/test/**/*.test.ts",
      "apps/example-*/test/**/*.test.ts",
    ],
  },
});
