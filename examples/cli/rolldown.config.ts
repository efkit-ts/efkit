import { defineConfig } from "rolldown";
import { effexCompiler } from "@effex/compiler";

export default defineConfig({
  input: { index: "src/main.ts" },
  plugins: effexCompiler(),
  external: [/^@effex\/(app|core|events|utils)(\/|$)/, "effect"],
  output: { dir: "dist", format: "esm", sourcemap: true },
});
