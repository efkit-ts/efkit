import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts", create: "src/cli.ts" },
  plugins: efkitCompiler(),
  deps: { alwaysBundle: [/^@efkit\//], onlyBundle: ["es-toolkit", "jmespath"] },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  dts: false,
});
