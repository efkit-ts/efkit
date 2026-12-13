import { defineConfig } from "tsdown";
import { tsrsTransform } from "./packages/compiler/src/compiler/tsrs-transform.js";

const builds: { entry: Record<string, string>; outDir: string }[] = [
  ...[
    "client",
    "client-fetch",
    "client-grpc",
    "client-kafka",
    "client-mailer",
    "graphql",
    "graphql-yoga",
    "graphql-apollo",
    "rpc",
    "messaging-socketio",
    "rpc-trpc",
    "renderer",
  ].map((name) => ({
    entry: { index: `packages/${name}/src/index.ts` },
    outDir: `packages/${name}/dist`,
  })),
  {
    entry: {
      index: "packages/renderer-jsx/src/index.ts",
      email: "packages/renderer-jsx/src/email/index.ts",
    },
    outDir: "packages/renderer-jsx/dist",
  },
  {
    entry: { index: "packages/utils/src/index.ts" },
    outDir: "packages/utils/dist",
  },
  {
    entry: {
      index: "packages/core/src/index.ts",
      extension: "packages/core/src/extension.ts",
      runtime: "packages/core/src/runtime.ts",
      contracts: "packages/core/src/contracts.ts",
    },
    outDir: "packages/core/dist",
  },
  {
    entry: {
      index: "packages/app/src/index.ts",
    },
    outDir: "packages/app/dist",
  },
  {
    entry: { index: "packages/logger/src/index.ts" },
    outDir: "packages/logger/dist",
  },
  {
    entry: { index: "packages/logger-pino/src/index.ts" },
    outDir: "packages/logger-pino/dist",
  },
  {
    entry: { index: "packages/logger-consola/src/index.ts" },
    outDir: "packages/logger-consola/dist",
  },
  {
    entry: { index: "packages/retry/src/index.ts" },
    outDir: "packages/retry/dist",
  },
  {
    entry: { index: "packages/rate-limit/src/index.ts" },
    outDir: "packages/rate-limit/dist",
  },
  {
    entry: { index: "packages/storage/src/index.ts" },
    outDir: "packages/storage/dist",
  },
  {
    entry: { index: "packages/upload/src/index.ts" },
    outDir: "packages/upload/dist",
  },
  {
    entry: { index: "packages/change-tracker/src/index.ts" },
    outDir: "packages/change-tracker/dist",
  },
  {
    entry: { index: "packages/state-machine/src/index.ts" },
    outDir: "packages/state-machine/dist",
  },
  {
    entry: { index: "packages/feature/src/index.ts" },
    outDir: "packages/feature/dist",
  },
  {
    entry: { index: "packages/feature-launchdarkly/src/index.ts" },
    outDir: "packages/feature-launchdarkly/dist",
  },
  {
    entry: { index: "packages/feature-unleash/src/index.ts" },
    outDir: "packages/feature-unleash/dist",
  },
  {
    entry: { index: "packages/cache/src/index.ts" },
    outDir: "packages/cache/dist",
  },
  {
    entry: { index: "packages/cache-redis/src/index.ts" },
    outDir: "packages/cache-redis/dist",
  },
  {
    entry: { index: "packages/mikro-orm/src/index.ts" },
    outDir: "packages/mikro-orm/dist",
  },
  {
    entry: { index: "packages/typeorm/src/index.ts" },
    outDir: "packages/typeorm/dist",
  },
  {
    entry: { index: "packages/drizzle/src/index.ts" },
    outDir: "packages/drizzle/dist",
  },
  {
    entry: { index: "packages/health/src/index.ts" },
    outDir: "packages/health/dist",
  },
  {
    entry: { index: "packages/events/src/index.ts", chain: "packages/events/src/chain.ts" },
    outDir: "packages/events/dist",
  },
  {
    entry: {
      index: "packages/schema/src/index.ts",
      http: "packages/schema/src/events/http/index.ts",
      ws: "packages/schema/src/events/ws/index.ts",
      messaging: "packages/schema/src/events/messaging/index.ts",
      cli: "packages/schema/src/events/cli/index.ts",
      grpc: "packages/schema/src/events/grpc/index.ts",
      tasks: "packages/schema/src/events/tasks/index.ts",
      trpc: "packages/schema/src/events/trpc/index.ts",
      generators: "packages/schema/src/generators/index.ts",
      "generator-documents": "packages/schema/src/generators/documents.ts",
      "generator-rpc": "packages/schema/src/generators/rpc.ts",
    },
    outDir: "packages/schema/dist",
  },
  {
    entry: { index: "packages/http/src/index.ts" },
    outDir: "packages/http/dist",
  },
  {
    entry: { index: "packages/rpc-grpc/src/index.ts" },
    outDir: "packages/rpc-grpc/dist",
  },
  {
    entry: { index: "packages/cli/src/index.ts" },
    outDir: "packages/cli/dist",
  },
  {
    entry: {
      index: "packages/schema-cli/src/index.ts",
      openapi: "packages/schema-cli/src/openapi.ts",
      asyncapi: "packages/schema-cli/src/asyncapi.ts",
    },
    outDir: "packages/schema-cli/dist",
  },
  {
    entry: {
      index: "packages/apidocs/src/index.ts",
      openapi: "packages/apidocs/src/openapi.ts",
      asyncapi: "packages/apidocs/src/asyncapi.ts",
    },
    outDir: "packages/apidocs/dist",
  },
  {
    entry: { index: "packages/rest/src/index.ts" },
    outDir: "packages/rest/dist",
  },
  {
    entry: { index: "packages/messaging-ws/src/index.ts" },
    outDir: "packages/messaging-ws/dist",
  },
  {
    entry: { index: "packages/messaging/src/index.ts" },
    outDir: "packages/messaging/dist",
  },
  {
    entry: { index: "packages/messaging-kafka/src/index.ts" },
    outDir: "packages/messaging-kafka/dist",
  },
  {
    entry: { index: "packages/http-uws/src/index.ts" },
    outDir: "packages/http-uws/dist",
  },
  {
    entry: { index: "packages/tasks/src/index.ts" },
    outDir: "packages/tasks/dist",
  },
  {
    entry: { index: "packages/tasks-bullmq/src/index.ts" },
    outDir: "packages/tasks-bullmq/dist",
  },
  {
    entry: { index: "packages/tasks-agenda/src/index.ts" },
    outDir: "packages/tasks-agenda/dist",
  },
  {
    entry: { index: "packages/compiler/src/index.ts" },
    outDir: "packages/compiler/dist",
  },
  {
    entry: { index: "packages/oxlint-plugin/src/index.ts" },
    outDir: "packages/oxlint-plugin/dist",
  },
];

export default defineConfig(
  builds.map((config) => ({
    ...config,
    plugins: [tsrsTransform()],
    deps: { neverBundle: true as const },
    format: "esm" as const,
    fixedExtension: false,
    sourcemap: true,
    dts: false,
  })),
);
