import { effexCompiler } from "@effex/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts", cli: "src/cli.ts" },
  plugins: effexCompiler(),
  deps: { neverBundle: [/^@effex\//, /^@effect\//, /^effect(?:\/|$)/, /^@grpc\//] },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  clean: false,
  dts: false,
});
