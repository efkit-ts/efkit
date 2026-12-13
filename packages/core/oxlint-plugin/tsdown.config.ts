import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/index.ts" },
  deps: {
    neverBundle: ["@oxlint/plugins"],
    alwaysBundle: ["get-tsconfig"],
    onlyBundle: ["get-tsconfig", "resolve-pkg-maps"],
  },
  outDir: "dist",
  format: "esm",
  fixedExtension: false,
  sourcemap: true,
  clean: false,
  dts: false,
});
