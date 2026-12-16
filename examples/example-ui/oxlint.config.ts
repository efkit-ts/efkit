import ripple from "@efkit/config/oxlint/ripple";
import { defineConfig } from "oxlint";

export default defineConfig({
  ...ripple,
  ignorePatterns: ["**/dist/**", "src/generated/**"],
  // Stand-ins for the modules `@efkit/vite` generates, one per file but not one value each.
  overrides: [{ files: ["test/virtual/**/*.ts"], rules: { "efkit/one-export-per-file": "off" } }],
});
