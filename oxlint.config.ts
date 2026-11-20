import { defineConfig } from "oxlint";
import base from "@effex/config/oxlint/base";
import packages from "@effex/config/oxlint/package";
import app from "@effex/config/oxlint/app";
import tooling from "@effex/config/oxlint/tooling";

export default defineConfig({
  extends: [base],
  ignorePatterns: ["**/dist/**", ".vscode/**"],
  env: { node: true },
  overrides: [
    { files: ["packages/*/src/**/*.ts"], rules: packages.rules },
    {
      files: ["examples/*/src/**/*.ts"],
      rules: app.rules,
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
