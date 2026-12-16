import ripple from "@efkit/config/oxlint/ripple";
import { defineConfig } from "oxlint";

export default defineConfig({
  ...ripple,
  ignorePatterns: ["**/dist/**", "src/generated/**", "**/*.gen.ts"],
});
