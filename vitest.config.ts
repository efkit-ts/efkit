import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { tsrsTransform } from "./packages/compiler/src/compiler/tsrs-transform.js";

const integration = process.env.EFKIT_TEST_INTEGRATION === "1";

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
      {
        find: /^@efkit\/renderer-jsx\/email$/,
        replacement: fileURLToPath(
          new URL("./packages/renderer-jsx/src/email/index.ts", import.meta.url),
        ),
      },
      ...[
        "client-fetch",
        "client-grpc",
        "client-kafka",
        "client-mailer",
        "graphql-yoga",
        "graphql-apollo",
        "graphql",
        "client",
        "rpc-trpc",
        "rpc",
        "messaging-socketio",
        "renderer-jsx",
        "renderer",
      ].map((name) => ({
        find: `@efkit/${name}`,
        replacement: fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url)),
      })),
      {
        find: "@efkit/utils",
        replacement: fileURLToPath(new URL("./packages/utils/src/index.ts", import.meta.url)),
      },
      {
        find: /^@efkit\/app\/(.+)$/,
        replacement: fileURLToPath(new URL("./packages/app/src/$1.ts", import.meta.url)),
      },
      {
        find: "@efkit/app",
        replacement: fileURLToPath(new URL("./packages/app/src/index.ts", import.meta.url)),
      },
      {
        find: /^@efkit\/core\/(.+)$/,
        replacement: fileURLToPath(new URL("./packages/core/src/$1.ts", import.meta.url)),
      },
      {
        find: "@efkit/core",
        replacement: fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/logger-pino",
        replacement: fileURLToPath(new URL("./packages/logger-pino/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/logger-consola",
        replacement: fileURLToPath(
          new URL("./packages/logger-consola/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/logger",
        replacement: fileURLToPath(new URL("./packages/logger/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/retry",
        replacement: fileURLToPath(new URL("./packages/retry/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/rate-limit",
        replacement: fileURLToPath(new URL("./packages/rate-limit/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/cache-redis",
        replacement: fileURLToPath(new URL("./packages/cache-redis/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/storage",
        replacement: fileURLToPath(new URL("./packages/storage/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/upload",
        replacement: fileURLToPath(new URL("./packages/upload/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/change-tracker",
        replacement: fileURLToPath(
          new URL("./packages/change-tracker/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/state-machine",
        replacement: fileURLToPath(
          new URL("./packages/state-machine/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/feature-launchdarkly",
        replacement: fileURLToPath(
          new URL("./packages/feature-launchdarkly/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/feature-unleash",
        replacement: fileURLToPath(
          new URL("./packages/feature-unleash/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/feature",
        replacement: fileURLToPath(new URL("./packages/feature/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/cache",
        replacement: fileURLToPath(new URL("./packages/cache/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/mikro-orm",
        replacement: fileURLToPath(new URL("./packages/mikro-orm/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/typeorm",
        replacement: fileURLToPath(new URL("./packages/typeorm/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/drizzle",
        replacement: fileURLToPath(new URL("./packages/drizzle/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/health",
        replacement: fileURLToPath(new URL("./packages/health/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/events/chain",
        replacement: fileURLToPath(new URL("./packages/events/src/chain.ts", import.meta.url)),
      },
      {
        find: "@efkit/events",
        replacement: fileURLToPath(new URL("./packages/events/src/index.ts", import.meta.url)),
      },
      {
        find: /^@efkit\/schema\/(http|ws|messaging|cli|grpc|tasks|trpc)$/,
        replacement: fileURLToPath(
          new URL("./packages/schema/src/events/$1/index.ts", import.meta.url),
        ),
      },
      {
        find: /^@efkit\/schema\/generators\/(documents|rpc)$/,
        replacement: fileURLToPath(
          new URL("./packages/schema/src/generators/$1.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/schema/generators",
        replacement: fileURLToPath(
          new URL("./packages/schema/src/generators/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/schema",
        replacement: fileURLToPath(new URL("./packages/schema/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/schema-cli/openapi",
        replacement: fileURLToPath(
          new URL("./packages/schema-cli/src/openapi.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/schema-cli/asyncapi",
        replacement: fileURLToPath(
          new URL("./packages/schema-cli/src/asyncapi.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/schema-cli",
        replacement: fileURLToPath(new URL("./packages/schema-cli/src/index.ts", import.meta.url)),
      },
      {
        find: /^@efkit\/apidocs\/(openapi|asyncapi)$/,
        replacement: fileURLToPath(new URL("./packages/apidocs/src/$1.ts", import.meta.url)),
      },
      {
        find: "@efkit/apidocs",
        replacement: fileURLToPath(new URL("./packages/apidocs/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/rest",
        replacement: fileURLToPath(new URL("./packages/rest/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/http",
        replacement: fileURLToPath(new URL("./packages/http/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/rpc-grpc",
        replacement: fileURLToPath(new URL("./packages/rpc-grpc/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/cli",
        replacement: fileURLToPath(new URL("./packages/cli/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/tasks-bullmq",
        replacement: fileURLToPath(
          new URL("./packages/tasks-bullmq/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/tasks-agenda",
        replacement: fileURLToPath(
          new URL("./packages/tasks-agenda/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/tasks",
        replacement: fileURLToPath(new URL("./packages/tasks/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/messaging-ws",
        replacement: fileURLToPath(
          new URL("./packages/messaging-ws/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/messaging-kafka",
        replacement: fileURLToPath(
          new URL("./packages/messaging-kafka/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@efkit/messaging",
        replacement: fileURLToPath(new URL("./packages/messaging/src/index.ts", import.meta.url)),
      },
      {
        find: "@efkit/http-uws",
        replacement: fileURLToPath(new URL("./packages/http-uws/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    // Tests that bind real sockets are `*.integration.test.ts`; `pnpm test:integration`
    // runs only those, `pnpm test` runs everything else.
    include: integration
      ? ["packages/**/*.integration.test.ts"]
      : [
          "packages/**/*.test.{ts,tsx}",
          "apps/efkit/test/**/*.test.ts",
          "examples/example-*/test/**/*.test.ts",
        ],
    exclude: integration
      ? configDefaults.exclude
      : [...configDefaults.exclude, "**/*.integration.test.ts"],
  },
});
