import { defineConfig } from "rolldown";
import { effexCompiler } from "@effex/compiler";

export default defineConfig({
  input: { index: "src/main.ts" },
  plugins: effexCompiler(),
  external: [/^@effex\//, /^@effect\//, /^effect(?:\/|$)/],
  output: { dir: "dist", format: "esm", sourcemap: true },
});
