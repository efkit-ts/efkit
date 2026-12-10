import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts" },
  plugins: efkitCompiler(),
  deps: {
    neverBundle: [
      /^@efkit\/(app|core|events|utils|logger-pino)(\/|$)/,
      "effect",
      "pino",
      "pino-pretty",
    ],
    alwaysBundle: ["@efkit/logger"],
  },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  clean: false,
  dts: false,
});
