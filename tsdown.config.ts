import { defineConfig } from "tsdown";
import { tsrsTransform } from "./packages/core/compiler/src/compiler/tsrs-transform.js";

// A build names its own tsconfig when its JSX is not the workspace's: React's components compile to React's runtime.
const builds: { entry: Record<string, string>; outDir: string; tsconfig?: string }[] = [
  ...(
    [
      [
        "extensions",
        [
          "client",
          "client-fetch",
          "client-grpc",
          "client-kafka",
          "client-mailer",
          "client-storage",
          "renderer",
        ],
      ],
      ["graphql", ["graphql", "graphql-yoga", "graphql-apollo"]],
      ["rpc", ["rpc", "rpc-trpc", "rpc-jsonrpc"]],
      ["messaging", ["messaging-socketio"]],
    ] as [string, string[]][]
  ).flatMap(([group, names]) =>
    names.map((name) => ({
      entry: { index: `packages/${group}/${name}/src/index.ts` },
      outDir: `packages/${group}/${name}/dist`,
    })),
  ),
  {
    entry: {
      index: "packages/extensions/renderer-jsx/src/index.ts",
      email: "packages/extensions/renderer-jsx/src/email/index.ts",
    },
    outDir: "packages/extensions/renderer-jsx/dist",
  },
  {
    entry: { index: "packages/core/utils/src/index.ts" },
    outDir: "packages/core/utils/dist",
  },
  {
    entry: {
      index: "packages/core/core/src/index.ts",
      extension: "packages/core/core/src/extension.ts",
      runtime: "packages/core/core/src/runtime.ts",
      contracts: "packages/core/core/src/contracts.ts",
    },
    outDir: "packages/core/core/dist",
  },
  {
    entry: {
      index: "packages/core/app/src/index.ts",
    },
    outDir: "packages/core/app/dist",
  },
  {
    entry: { index: "packages/observability/logger/src/index.ts" },
    outDir: "packages/observability/logger/dist",
  },
  {
    entry: { index: "packages/observability/logger-pino/src/index.ts" },
    outDir: "packages/observability/logger-pino/dist",
  },
  {
    entry: { index: "packages/observability/logger-consola/src/index.ts" },
    outDir: "packages/observability/logger-consola/dist",
  },
  {
    entry: { index: "packages/resilience/retry/src/index.ts" },
    outDir: "packages/resilience/retry/dist",
  },
  {
    entry: { index: "packages/resilience/rate-limit/src/index.ts" },
    outDir: "packages/resilience/rate-limit/dist",
  },
  {
    entry: { index: "packages/file-storage/storage/src/index.ts" },
    outDir: "packages/file-storage/storage/dist",
  },
  {
    entry: { index: "packages/extensions/upload/src/index.ts" },
    outDir: "packages/extensions/upload/dist",
  },
  {
    entry: { index: "packages/extensions/change-tracker/src/index.ts" },
    outDir: "packages/extensions/change-tracker/dist",
  },
  {
    entry: { index: "packages/extensions/state-machine/src/index.ts" },
    outDir: "packages/extensions/state-machine/dist",
  },
  {
    entry: { index: "packages/extensions/feature/src/index.ts" },
    outDir: "packages/extensions/feature/dist",
  },
  {
    entry: { index: "packages/extensions/feature-launchdarkly/src/index.ts" },
    outDir: "packages/extensions/feature-launchdarkly/dist",
  },
  {
    entry: { index: "packages/extensions/feature-unleash/src/index.ts" },
    outDir: "packages/extensions/feature-unleash/dist",
  },
  {
    entry: { index: "packages/resilience/cache/src/index.ts" },
    outDir: "packages/resilience/cache/dist",
  },
  {
    entry: { index: "packages/resilience/cache-redis/src/index.ts" },
    outDir: "packages/resilience/cache-redis/dist",
  },
  {
    entry: { index: "packages/extensions/mikro-orm/src/index.ts" },
    outDir: "packages/extensions/mikro-orm/dist",
  },
  {
    entry: { index: "packages/extensions/typeorm/src/index.ts" },
    outDir: "packages/extensions/typeorm/dist",
  },
  {
    entry: { index: "packages/extensions/drizzle/src/index.ts" },
    outDir: "packages/extensions/drizzle/dist",
  },
  {
    entry: { index: "packages/observability/health/src/index.ts" },
    outDir: "packages/observability/health/dist",
  },
  {
    entry: { index: "packages/observability/metric/src/index.ts" },
    outDir: "packages/observability/metric/dist",
  },
  {
    entry: { index: "packages/core/event-bus/src/index.ts" },
    outDir: "packages/core/event-bus/dist",
  },
  {
    entry: {
      index: "packages/core/events/src/index.ts",
      chain: "packages/core/events/src/chain.ts",
    },
    outDir: "packages/core/events/dist",
  },
  {
    entry: {
      index: "packages/schemas/schema/src/index.ts",
      jit: "packages/schemas/schema/src/jit/index.ts",
      http: "packages/schemas/schema/src/events/http/index.ts",
      ws: "packages/schemas/schema/src/events/ws/index.ts",
      messaging: "packages/schemas/schema/src/events/messaging/index.ts",
      cli: "packages/schemas/schema/src/events/cli/index.ts",
      grpc: "packages/schemas/schema/src/events/grpc/index.ts",
      tasks: "packages/schemas/schema/src/events/tasks/index.ts",
      trpc: "packages/schemas/schema/src/events/trpc/index.ts",
      jsonrpc: "packages/schemas/schema/src/events/jsonrpc/index.ts",
      generators: "packages/schemas/schema/src/generators/index.ts",
      "generator-documents": "packages/schemas/schema/src/generators/documents.ts",
      "generator-rpc": "packages/schemas/schema/src/generators/rpc.ts",
    },
    outDir: "packages/schemas/schema/dist",
  },
  {
    entry: { index: "packages/http/http/src/index.ts" },
    outDir: "packages/http/http/dist",
  },
  {
    entry: { index: "packages/rpc/rpc-grpc/src/index.ts" },
    outDir: "packages/rpc/rpc-grpc/dist",
  },
  {
    entry: { index: "packages/cli/cli/src/index.ts" },
    outDir: "packages/cli/cli/dist",
  },
  {
    entry: {
      index: "packages/extensions/schema-cli/src/index.ts",
      openapi: "packages/extensions/schema-cli/src/openapi.ts",
      asyncapi: "packages/extensions/schema-cli/src/asyncapi.ts",
    },
    outDir: "packages/extensions/schema-cli/dist",
  },
  {
    entry: {
      index: "packages/extensions/apidocs/src/index.ts",
      openapi: "packages/extensions/apidocs/src/openapi.ts",
      asyncapi: "packages/extensions/apidocs/src/asyncapi.ts",
    },
    outDir: "packages/extensions/apidocs/dist",
  },
  {
    entry: { index: "packages/extensions/rest/src/index.ts" },
    outDir: "packages/extensions/rest/dist",
  },
  {
    entry: { index: "packages/messaging/messaging-ws/src/index.ts" },
    outDir: "packages/messaging/messaging-ws/dist",
  },
  {
    entry: { index: "packages/messaging/messaging/src/index.ts" },
    outDir: "packages/messaging/messaging/dist",
  },
  {
    entry: { index: "packages/messaging/messaging-kafka/src/index.ts" },
    outDir: "packages/messaging/messaging-kafka/dist",
  },
  {
    entry: { index: "packages/http/http-uws/src/index.ts" },
    outDir: "packages/http/http-uws/dist",
  },
  {
    entry: { index: "packages/tasks/tasks/src/index.ts" },
    outDir: "packages/tasks/tasks/dist",
  },
  {
    entry: { index: "packages/tasks/tasks-bullmq/src/index.ts" },
    outDir: "packages/tasks/tasks-bullmq/dist",
  },
  {
    entry: { index: "packages/tasks/tasks-agenda/src/index.ts" },
    outDir: "packages/tasks/tasks-agenda/dist",
  },
  {
    entry: { index: "packages/core/compiler/src/index.ts" },
    outDir: "packages/core/compiler/dist",
  },
  {
    entry: { index: "packages/core/oxlint-plugin/src/index.ts" },
    outDir: "packages/core/oxlint-plugin/dist",
  },
  {
    entry: {
      index: "packages/ui/ui/src/index.ts",
      dialog: "packages/ui/ui/src/dialog.ts",
      form: "packages/ui/ui/src/form.ts",
      store: "packages/ui/ui/src/store.ts",
      "event-bus": "packages/ui/ui/src/event-bus.ts",
      channel: "packages/ui/ui/src/channel.ts",
      "oidc-client": "packages/ui/ui/src/oidc-client.ts",
      http: "packages/ui/ui/src/http.ts",
      ws: "packages/ui/ui/src/ws.ts",
      sse: "packages/ui/ui/src/sse.ts",
    },
    outDir: "packages/ui/ui/dist",
  },
  {
    entry: {
      index: "packages/ui/ui-platform/src/index.ts",
      client: "packages/ui/ui-platform/src/client/index.ts",
      router: "packages/ui/ui-platform/src/router/index.ts",
    },
    outDir: "packages/ui/ui-platform/dist",
  },
  {
    entry: {
      index: "packages/ui/ui-platform-ripple/src/index.ts",
      environment: "packages/ui/ui-platform-ripple/src/environment.ts",
      client: "packages/ui/ui-platform-ripple/src/client/index.ts",
      router: "packages/ui/ui-platform-ripple/src/router/index.ts",
      vite: "packages/ui/ui-platform-ripple/src/vite/index.ts",
    },
    outDir: "packages/ui/ui-platform-ripple/dist",
  },
  {
    entry: {
      index: "packages/ui/ui-platform-react/src/index.ts",
      environment: "packages/ui/ui-platform-react/src/environment.ts",
      client: "packages/ui/ui-platform-react/src/client/index.ts",
      router: "packages/ui/ui-platform-react/src/router/index.ts",
      vite: "packages/ui/ui-platform-react/src/vite/index.ts",
    },
    outDir: "packages/ui/ui-platform-react/dist",
  },
  {
    entry: {
      index: "packages/ui/ui-platform-lit/src/index.ts",
      environment: "packages/ui/ui-platform-lit/src/environment.ts",
      controllers: "packages/ui/ui-platform-lit/src/controllers.ts",
      "hydrate-support": "packages/ui/ui-platform-lit/src/client/hydrate-support.ts",
      client: "packages/ui/ui-platform-lit/src/client/index.ts",
      router: "packages/ui/ui-platform-lit/src/router/index.ts",
      vite: "packages/ui/ui-platform-lit/src/vite/index.ts",
    },
    outDir: "packages/ui/ui-platform-lit/dist",
  },
  {
    entry: {
      index: "packages/ui/ui-lit/src/index.ts",
      dialog: "packages/ui/ui-lit/src/dialog.ts",
      form: "packages/ui/ui-lit/src/form.ts",
      store: "packages/ui/ui-lit/src/store.ts",
      services: "packages/ui/ui-lit/src/services.ts",
      "oidc-client": "packages/ui/ui-lit/src/oidc-client.ts",
      ws: "packages/ui/ui-lit/src/ws.ts",
      sse: "packages/ui/ui-lit/src/sse.ts",
    },
    outDir: "packages/ui/ui-lit/dist",
    tsconfig: "packages/ui/ui-lit/tsconfig.build.json",
  },
  {
    entry: {
      index: "packages/ui/ui-react/src/index.ts",
      dialog: "packages/ui/ui-react/src/dialog.ts",
      form: "packages/ui/ui-react/src/form.ts",
      store: "packages/ui/ui-react/src/store.ts",
      services: "packages/ui/ui-react/src/services.ts",
      channel: "packages/ui/ui-react/src/channel.ts",
      "oidc-client": "packages/ui/ui-react/src/oidc-client.ts",
      ws: "packages/ui/ui-react/src/ws.ts",
      sse: "packages/ui/ui-react/src/sse.ts",
    },
    outDir: "packages/ui/ui-react/dist",
    tsconfig: "packages/ui/ui-react/tsconfig.build.json",
  },
  {
    entry: {
      index: "packages/ui/ui-vite/src/index.ts",
      syntax: "packages/ui/ui-vite/src/syntax/index.ts",
      worker: "packages/ui/ui-vite/src/services/dev-worker.ts",
      "routes-cli": "packages/ui/ui-vite/src/services/routes-cli.ts",
    },
    outDir: "packages/ui/ui-vite/dist",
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
