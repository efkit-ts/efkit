import { defineConfig } from "tsdown";
import { effexCompiler } from "@effex/compiler";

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
