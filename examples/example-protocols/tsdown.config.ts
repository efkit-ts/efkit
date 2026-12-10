import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts", cli: "src/cli.ts" },
  plugins: efkitCompiler(),
  deps: { neverBundle: true },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  dts: false,
});
