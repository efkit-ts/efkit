import { effexCompiler } from "@effex/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts", create: "src/cli.ts" },
  plugins: effexCompiler(),
  deps: { alwaysBundle: [/^@effex\//] },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  dts: false,
});
