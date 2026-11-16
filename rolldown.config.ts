import { defineConfig } from "rolldown";
import { tsrsTransform } from "./packages/compiler/src/compiler/tsrs-transform.js";

export default defineConfig([
  {
    plugins: [tsrsTransform()],
    input: "packages/utils/src/index.ts",
    output: { dir: "packages/utils/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: {
      index: "packages/core/src/index.ts",
      extension: "packages/core/src/extension.ts",
      runtime: "packages/core/src/runtime.ts",
      contracts: "packages/core/src/contracts.ts",
    },
    output: { dir: "packages/core/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: {
      index: "packages/app/src/index.ts",
      effect: "packages/app/src/effect.ts",
      host: "packages/app/src/host.ts",
    },
    output: { dir: "packages/app/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/logger/src/index.ts",
    output: { dir: "packages/logger/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/events/src/index.ts",
    output: { dir: "packages/events/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/http/src/index.ts",
    output: { dir: "packages/http/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/platform-uws/src/index.ts",
    output: { dir: "packages/platform-uws/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/compiler/src/index.ts",
    output: { dir: "packages/compiler/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
  {
    plugins: [tsrsTransform()],
    input: "packages/oxlint-plugin/src/index.ts",
    output: { dir: "packages/oxlint-plugin/dist", format: "esm", sourcemap: true, cleanDir: true },
    external: (id) => !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("packages/"),
  },
]);
