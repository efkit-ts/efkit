import { effexCompiler } from "@effex/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts" },
  plugins: effexCompiler(),
  deps: {
    neverBundle: [
      /^@effex\/(app|core|events|utils|logger-pino)(\/|$)/,
      "effect",
      "pino",
      "pino-pretty",
    ],
    alwaysBundle: ["@effex/logger"],
  },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  clean: false,
  dts: false,
});
