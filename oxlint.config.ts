import { appArchitecture } from "@efkit/config/architecture";
import app from "@efkit/config/oxlint/app";
import base from "@efkit/config/oxlint/base";
import packages from "@efkit/config/oxlint/package";
import tooling from "@efkit/config/oxlint/tooling";
import { defineConfig } from "oxlint";

const efkitApp = appArchitecture();

export default defineConfig({
  extends: [base],
  ignorePatterns: [
    "**/dist/**",
    ".vscode/**",
    ".agents/**",
    "packages/extensions/client-grpc/test/generated/**",
    "packages/extensions/client-fetch/test/generated/**",
    "apps/efkit/test/fixtures/generated/**",
  ],
  env: { node: true },
  overrides: [
    { files: ["packages/*/*/src/**/*.{ts,tsx}"], rules: packages.rules },
    {
      files: ["apps/*/src/**/*.ts"],
      rules: app.rules,
    },
    {
      files: ["apps/docs/src/components/ui/**/*.tsx"],
      rules: { "efkit/one-export-per-file": "off" },
    },
    {
      files: ["apps/docs/src/lib/utils.ts"],
      rules: { "efkit/architecture": "off" },
    },
    {
      // An Astro endpoint exports `prerender` and its HTTP method.
      files: ["apps/docs/src/pages/**"],
      rules: { "efkit/one-export-per-file": "off" },
    },
    {
      files: ["apps/efkit/src/**/*.ts"],
      rules: {
        ...app.rules,
        "efkit/architecture": [
          "error",
          {
            ...efkitApp,
            imports: {
              ...efkitApp.imports,
              bundledDependencies: [
                "@efkit/app",
                "@efkit/cli",
                "@efkit/client-fetch",
                "@efkit/core",
                "@efkit/events",
                "@efkit/logger",
                "@efkit/logger-consola",
                "@efkit/schema",
              ],
            },
          },
        ],
      },
    },
    {
      files: ["packages/core/compiler/src/**/*.ts", "packages/core/oxlint-plugin/src/**/*.ts"],
      rules: tooling.rules,
    },
    {
      // Benchmark fixtures mirror each framework's file conventions (Next metadata/default,
      // Waku getConfig), and suite modules group helpers by measurement stage.
      files: ["apps/ui-benchmark/**"],
      rules: { "efkit/one-export-per-file": "off" },
    },
    {
      files: [
        "packages/core/compiler/test/fixtures/**/*.ts",
        "examples/example-ui-ripple/test/virtual/**/*.ts",
        "packages/ui/ui-platform-react/test/fixtures/**/*.{ts,tsx}",
        "packages/ui/ui-platform-react/test/client/support.tsx",
        "packages/ui/ui-react/test/fixtures/**/*.tsx",
      ],
      rules: { "efkit/one-export-per-file": "off" },
    },
  ],
});
