import { ripple } from "@ripple-ts/vite-plugin";
import reactPlugin from "@vitejs/plugin-react";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { injectionPlugin } from "./packages/core/compiler/src/compiler/injection-plugin.js";
import { tsrsTransform } from "./packages/core/compiler/src/compiler/tsrs-transform.js";
import { litInlineActions } from "./packages/ui/ui-platform-lit/src/vite/lit-inline-actions.js";
import { reactInlineActions } from "./packages/ui/ui-platform-react/src/vite/react-inline-actions.js";
import { react as reactRenderer } from "./packages/ui/ui-platform-react/src/vite/react.js";
import { lazyPropsPlugin } from "./packages/ui/ui-platform-ripple/src/vite/lazy-props-plugin.js";
import { rippleInlineActions } from "./packages/ui/ui-platform-ripple/src/vite/ripple-inline-actions.js";
import { ripple as rippleRenderer } from "./packages/ui/ui-platform-ripple/src/vite/ripple.js";
import { svgComponentsPlugin } from "./packages/ui/ui-platform-ripple/src/vite/svg-components-plugin.js";
import { resolveOptions } from "./packages/ui/ui-vite/src/lib/resolve-options.js";
import { sourceAliases } from "./packages/ui/ui-vite/src/lib/source-aliases.js";
import { efkitRoutes } from "./packages/ui/ui-vite/src/plugins/efkit-routes.js";

const integration = process.env.EFKIT_TEST_INTEGRATION === "1";
const bun = "bun" in process.versions;
const uws = process.env.EFKIT_TEST_HOST === "uws";
// Every suite runs on each platform `#test-platform` selects: Bun, Node, and Node with
// uWebSockets.js when `EFKIT_TEST_HOST=uws`.
// uWebSockets.js is a native Node addon that Bun cannot load, so its adapter and example run on Node.
const uwsTests = [
  "examples/example-uws/test/**/*.test.ts",
  "packages/http/http-uws/test/**/*.test.ts",
];
// These CLI tests change the process-wide cwd, which worker threads refuse.
const cwdTests = ["apps/efkit/test/{compile,process,scaffolding,type-generation}.test.ts"];

// `bun --bun` puts a `node` that starts Bun first on the path. Child `node`, `pnpm`, `tsdown` and
// `vite` processes are the Node toolchain or a program declared for Node, so they get Node's;
// code under test runs on `process.execPath`.
if (bun) {
  const self = realpathSync(process.execPath);
  process.env.PATH = process.env
    .PATH!.split(delimiter)
    .filter((dir) => !existsSync(join(dir, "node")) || realpathSync(join(dir, "node")) !== self)
    .join(delimiter);
}
// The options `@efkit/vite` resolves for the UI example, which its tests run as the build does.
const uiOptions = resolveOptions({ renderer: rippleRenderer() });
const exampleRoot = fileURLToPath(new URL("./examples/example-ui-ripple", import.meta.url));

const rippleOptions = { excludeRippleExternalModules: true } as const;

// The options `@efkit/vite` resolves for the React example, which its tests run as the build does.
const reactOptions = resolveOptions({ renderer: reactRenderer() });
const reactExampleRoot = fileURLToPath(new URL("./examples/example-ui-react", import.meta.url));

const alias = [
  {
    find: /^#test-platform$/,
    replacement: fileURLToPath(new URL("./scripts/test-platform/index.ts", import.meta.url)),
  },
  {
    find: /^graphql$/,
    replacement: fileURLToPath(
      new URL("./packages/graphql/graphql/node_modules/graphql/index.js", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/renderer-jsx\/email$/,
    replacement: fileURLToPath(
      new URL("./packages/extensions/renderer-jsx/src/email/index.ts", import.meta.url),
    ),
  },
  ...(
    [
      [
        "extensions",
        [
          "client-fetch",
          "client-grpc",
          "client-kafka",
          "client-mailer",
          "client",
          "renderer-jsx",
          "renderer",
        ],
      ],
      ["graphql", ["graphql-yoga", "graphql-apollo", "graphql"]],
      ["rpc", ["rpc-trpc", "rpc-jsonrpc", "rpc"]],
      ["messaging", ["messaging-socketio"]],
    ] as [string, string[]][]
  ).flatMap(([group, names]) =>
    names.map((name) => ({
      find: `@efkit/${name}`,
      replacement: fileURLToPath(
        new URL(`./packages/${group}/${name}/src/index.ts`, import.meta.url),
      ),
    })),
  ),
  {
    find: "@efkit/utils",
    replacement: fileURLToPath(new URL("./packages/core/utils/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/app\/(.+)$/,
    replacement: fileURLToPath(new URL("./packages/core/app/src/$1.ts", import.meta.url)),
  },
  {
    find: "@efkit/app",
    replacement: fileURLToPath(new URL("./packages/core/app/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/core\/(.+)$/,
    replacement: fileURLToPath(new URL("./packages/core/core/src/$1.ts", import.meta.url)),
  },
  {
    find: "@efkit/core",
    replacement: fileURLToPath(new URL("./packages/core/core/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/logger-pino",
    replacement: fileURLToPath(
      new URL("./packages/observability/logger-pino/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/logger-consola",
    replacement: fileURLToPath(
      new URL("./packages/observability/logger-consola/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/logger",
    replacement: fileURLToPath(
      new URL("./packages/observability/logger/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/retry",
    replacement: fileURLToPath(
      new URL("./packages/resilience/retry/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/rate-limit",
    replacement: fileURLToPath(
      new URL("./packages/resilience/rate-limit/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/cache-redis",
    replacement: fileURLToPath(
      new URL("./packages/resilience/cache-redis/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/storage",
    replacement: fileURLToPath(
      new URL("./packages/file-storage/storage/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/upload",
    replacement: fileURLToPath(
      new URL("./packages/extensions/upload/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/change-tracker",
    replacement: fileURLToPath(
      new URL("./packages/extensions/change-tracker/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/state-machine",
    replacement: fileURLToPath(
      new URL("./packages/extensions/state-machine/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/feature-launchdarkly",
    replacement: fileURLToPath(
      new URL("./packages/extensions/feature-launchdarkly/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/feature-unleash",
    replacement: fileURLToPath(
      new URL("./packages/extensions/feature-unleash/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/feature",
    replacement: fileURLToPath(
      new URL("./packages/extensions/feature/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/cache",
    replacement: fileURLToPath(
      new URL("./packages/resilience/cache/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/mikro-orm",
    replacement: fileURLToPath(
      new URL("./packages/extensions/mikro-orm/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/typeorm",
    replacement: fileURLToPath(
      new URL("./packages/extensions/typeorm/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/drizzle",
    replacement: fileURLToPath(
      new URL("./packages/extensions/drizzle/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/health",
    replacement: fileURLToPath(
      new URL("./packages/observability/health/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/metric",
    replacement: fileURLToPath(
      new URL("./packages/observability/metric/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/event-bus",
    replacement: fileURLToPath(new URL("./packages/core/event-bus/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/events/chain",
    replacement: fileURLToPath(new URL("./packages/core/events/src/chain.ts", import.meta.url)),
  },
  {
    find: "@efkit/events",
    replacement: fileURLToPath(new URL("./packages/core/events/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/schema\/(http|ws|messaging|cli|grpc|tasks|trpc|jsonrpc)$/,
    replacement: fileURLToPath(
      new URL("./packages/schemas/schema/src/events/$1/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/schema\/generators\/(documents|rpc)$/,
    replacement: fileURLToPath(
      new URL("./packages/schemas/schema/src/generators/$1.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/schema/generators",
    replacement: fileURLToPath(
      new URL("./packages/schemas/schema/src/generators/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/schema",
    replacement: fileURLToPath(new URL("./packages/schemas/schema/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/schema-cli/openapi",
    replacement: fileURLToPath(
      new URL("./packages/extensions/schema-cli/src/openapi.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/schema-cli/asyncapi",
    replacement: fileURLToPath(
      new URL("./packages/extensions/schema-cli/src/asyncapi.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/schema-cli",
    replacement: fileURLToPath(
      new URL("./packages/extensions/schema-cli/src/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/apidocs\/(openapi|asyncapi)$/,
    replacement: fileURLToPath(new URL("./packages/extensions/apidocs/src/$1.ts", import.meta.url)),
  },
  {
    find: "@efkit/apidocs",
    replacement: fileURLToPath(
      new URL("./packages/extensions/apidocs/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/rest",
    replacement: fileURLToPath(new URL("./packages/extensions/rest/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/http",
    replacement: fileURLToPath(new URL("./packages/http/http/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/rpc-grpc",
    replacement: fileURLToPath(new URL("./packages/rpc/rpc-grpc/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/cli",
    replacement: fileURLToPath(new URL("./packages/cli/cli/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/tasks-bullmq",
    replacement: fileURLToPath(
      new URL("./packages/tasks/tasks-bullmq/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/tasks-agenda",
    replacement: fileURLToPath(
      new URL("./packages/tasks/tasks-agenda/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/tasks",
    replacement: fileURLToPath(new URL("./packages/tasks/tasks/src/index.ts", import.meta.url)),
  },
  {
    find: "@efkit/messaging-ws",
    replacement: fileURLToPath(
      new URL("./packages/messaging/messaging-ws/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/messaging-kafka",
    replacement: fileURLToPath(
      new URL("./packages/messaging/messaging-kafka/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/messaging",
    replacement: fileURLToPath(
      new URL("./packages/messaging/messaging/src/index.ts", import.meta.url),
    ),
  },
  {
    find: "@efkit/http-uws",
    replacement: fileURLToPath(new URL("./packages/http/http-uws/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/vite\/syntax$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-vite/src/syntax/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform\/hydration$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform/src/client/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform\/router$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform/src/router/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-react\/hydration$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-react/src/client/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-react\/environment$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-react/src/environment.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-react\/router$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-react/src/router/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-react\/vite$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-react/src/vite/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-react$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/dialog$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/dialog.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/form$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/form.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/store$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/store.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/services$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/services.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/channel$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/channel.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/(?:auth|oidc-client)$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-react/src/oidc-client.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-react\/ws$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/ws.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-react\/sse$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-react/src/sse.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/dialog$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/dialog.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/form$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/form.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/store$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/store.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/services$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/services.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/channel$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/channel.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/(?:auth|oidc-client)$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-ripple/src/oidc-client.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-ripple\/ws$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/ws.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-ripple\/sse$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-ripple/src/sse.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-platform-lit\/hydration$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/client/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-lit\/environment$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/environment.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-lit\/controllers$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/controllers.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-lit\/router$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/router/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-lit\/vite$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/vite/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-lit$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-lit/src/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-lit$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/dialog$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/dialog.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/form$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/form.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/store$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/store.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/services$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/services.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/(?:auth|oidc-client)$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/oidc-client.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/ws$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/ws.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-lit\/sse$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-lit/src/sse.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui-platform-react$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-react/src/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-ripple\/router$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-ripple/src/router/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-ripple\/vite$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-ripple/src/vite/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-ripple\/hydration$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-ripple/src/client/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-ripple\/environment$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-ripple/src/environment.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform-ripple$/,
    replacement: fileURLToPath(
      new URL("./packages/ui/ui-platform-ripple/src/index.ts", import.meta.url),
    ),
  },
  {
    find: /^@efkit\/ui-platform$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui-platform/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/index.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/dialog$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/dialog.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/form$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/form.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/store$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/store.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/event-bus$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/event-bus.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/channel$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/channel.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/(?:auth|oidc-client)$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/oidc-client.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/http$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/http.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/ws$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/ws.ts", import.meta.url)),
  },
  {
    find: /^@efkit\/ui\/sse$/,
    replacement: fileURLToPath(new URL("./packages/ui/ui/src/sse.ts", import.meta.url)),
  },
];

const uiCompiler = (tsconfig: string) => [injectionPlugin({ tsconfig }), tsrsTransform()];

export default defineConfig({
  test: {
    // Bun starts worker threads faster than forked processes.
    ...(bun ? { pool: "threads" } : {}),
    projects: [
      {
        plugins: [tsrsTransform()],
        resolve: { alias },
        test: {
          name: integration ? "integration" : "unit",
          include: integration
            ? [
                "packages/**/*.integration.test.ts",
                "examples/example-*/test/**/*.integration.test.ts",
              ]
            : [
                "packages/**/*.test.{ts,tsx}",
                "apps/efkit/test/**/*.test.ts",
                "examples/example-*/test/**/*.test.ts",
              ],
          exclude: [
            ...configDefaults.exclude,
            ...(!uws ? uwsTests : []),
            ...(integration
              ? []
              : [
                  ...cwdTests,
                  "**/*.integration.test.ts",
                  // The UI proofs compile `.tsrx` and `.tsx` with their renderer's plugins, in the projects below.
                  "packages/ui/ui-platform-ripple/test/{server,client}/**",
                  "packages/ui/ui-platform-react/test/{server,client}/**",
                  "packages/ui/ui-platform-lit/test/{server,client}/**",
                  "packages/ui/ui-react/test/**",
                  "packages/ui/ui-lit/test/**",
                  "packages/ui/ui-ripple/test/**",
                  "examples/example-ui-ripple/test/**",
                  "examples/example-ui-react/test/**",
                ]),
          ],
        },
      },
      {
        plugins: [tsrsTransform()],
        resolve: { alias },
        test: { name: "unit-cwd", include: cwdTests, pool: "forks" },
      },
      {
        plugins: [
          // The plugins of `@efkit/vite` that find what the application holds, as the build does.
          efkitRoutes(uiOptions),
          svgComponentsPlugin(),
          rippleInlineActions(),
          lazyPropsPlugin(),
          ...ripple({ ...rippleOptions, ssr: true }),
          // The example's handlers read class services, as the application's build wires them.
          ...uiCompiler("examples/example-ui-ripple/tsconfig.json"),
        ],
        resolve: {
          alias: [
            ...Object.entries(sourceAliases(exampleRoot, uiOptions.app)).map(
              ([find, replacement]) => ({
                find,
                replacement,
              }),
            ),
            // The generated modules of `@efkit/vite`, as the example's tests need them.
            {
              find: "virtual:efkit/assets",
              replacement: fileURLToPath(
                new URL("./examples/example-ui-ripple/test/virtual/assets.ts", import.meta.url),
              ),
            },
            ...alias,
          ],
          conditions: ["node"],
        },
        test: {
          name: "ui-ripple-server",
          include: [
            "packages/ui/ui-platform-ripple/test/server/**/*.test.ts",
            "examples/example-ui-ripple/test/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        plugins: [
          // The plugins of `@efkit/vite` that find what the application holds, as the build does.
          efkitRoutes(reactOptions),
          reactInlineActions(),
          reactPlugin(),
          // The example's handlers read class services, as the application's build wires them.
          ...uiCompiler("examples/example-ui-react/tsconfig.json"),
        ],
        resolve: {
          alias: [
            ...Object.entries(sourceAliases(reactExampleRoot, reactOptions.app)).map(
              ([find, replacement]) => ({
                find,
                replacement,
              }),
            ),
            {
              find: "virtual:efkit/assets",
              replacement: fileURLToPath(
                new URL("./examples/example-ui-react/test/virtual/assets.ts", import.meta.url),
              ),
            },
            ...alias,
          ],
          conditions: ["node"],
        },
        test: {
          name: "ui-react-server",
          include: [
            "packages/ui/ui-platform-react/test/server/**/*.test.ts",
            "packages/ui/ui-platform-react/test/vite/**/*.test.ts",
            "examples/example-ui-react/test/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        plugins: [reactInlineActions(), reactPlugin(), tsrsTransform()],
        resolve: { alias },
        test: {
          name: "ui-react-client",
          include: [
            "packages/ui/ui-platform-react/test/client/**/*.test.{ts,tsx}",
            "packages/ui/ui-react/test/**/*.test.{ts,tsx}",
            "examples/example-ui-react/test/client/**/*.test.{ts,tsx}",
          ],
          environment: "jsdom",
          setupFiles: ["packages/ui/ui-platform-react/test/jsdom.test-setup.ts"],
        },
      },
      {
        plugins: [
          rippleInlineActions(),
          lazyPropsPlugin(),
          ...ripple(rippleOptions),
          tsrsTransform(),
        ],
        resolve: { alias, conditions: ["browser"] },
        test: {
          name: "ui-ripple-client",
          include: [
            "packages/ui/ui-platform-ripple/test/client/**/*.test.ts",
            "packages/ui/ui-ripple/test/**/*.test.ts",
            "examples/example-ui-ripple/test/client/**/*.test.ts",
          ],
          environment: "jsdom",
          setupFiles: ["packages/ui/ui-platform-ripple/test/jsdom.test-setup.ts"],
        },
      },
      {
        plugins: [litInlineActions(), tsrsTransform()],
        resolve: { alias, conditions: ["node"] },
        test: {
          name: "ui-lit-server",
          include: [
            "packages/ui/ui-platform-lit/test/server/**/*.test.ts",
            "packages/ui/ui-platform-lit/test/vite/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        plugins: [tsrsTransform()],
        resolve: { alias },
        test: {
          name: "ui-lit-client",
          include: [
            "packages/ui/ui-platform-lit/test/client/**/*.test.ts",
            "packages/ui/ui-lit/test/**/*.test.ts",
          ],
          environment: "jsdom",
          setupFiles: ["packages/ui/ui-platform-lit/test/jsdom.test-setup.ts"],
        },
      },
    ].filter(({ test: { name } }) =>
      integration ? name === "integration" : name !== "integration",
    ),
  },
});
