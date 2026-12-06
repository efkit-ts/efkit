import { efkitCompiler } from "@efkit/compiler";
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/main.ts" },
  plugins: efkitCompiler(),
  deps: { neverBundle: [/^@efkit\//, /^@effect\//, /^effect(?:\/|$)/] },
  format: "esm",
  fixedExtension: false,
});
