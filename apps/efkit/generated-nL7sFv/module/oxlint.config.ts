import app from "@efkit/config/oxlint/app";
import { defineConfig } from "oxlint";

export default defineConfig({ ...app, ignorePatterns: ["**/dist/**", "src/generated/**"] });
