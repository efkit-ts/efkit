import { appArchitecture } from "@effex/config/architecture";
import app from "@effex/config/oxlint/app";
import base from "@effex/config/oxlint/base";
import packages from "@effex/config/oxlint/package";
import tooling from "@effex/config/oxlint/tooling";
import { defineConfig } from "oxlint";

const effexApp = appArchitecture();

export default defineConfig({
  extends: [base],
  ignorePatterns: [
    "**/dist/**",
    ".vscode/**",
    ".agents/**",
    "packages/client-grpc/test/generated/**",
    "packages/client-fetch/test/generated/**",
    "apps/effex/test/fixtures/generated/**",
  ],
  env: { node: true },
  overrides: [
    { files: ["packages/*/src/**/*.ts"], rules: packages.rules },
    {
      files: ["apps/*/src/**/*.ts"],
      rules: app.rules,
    },
    {
      files: ["apps/effex/src/**/*.ts"],
      rules: {
        ...app.rules,
        "effex/architecture": [
          "error",
          {
            ...effexApp,
            imports: {
              ...effexApp.imports,
              bundledDependencies: [
                "@effex/app",
                "@effex/cli",
                "@effex/client-fetch",
                "@effex/core",
                "@effex/events",
                "@effex/logger",
                "@effex/logger-consola",
                "@effex/schema",
              ],
            },
          },
        ],
      },
    },
    {
      files: ["packages/compiler/src/**/*.ts", "packages/oxlint-plugin/src/**/*.ts"],
      rules: tooling.rules,
    },
    {
      files: ["packages/compiler/test/fixtures/**/*.ts"],
      rules: { "effex/one-export-per-file": "off" },
    },
  ],
});
