import { lit } from "@efkit/ui-platform-lit/vite";
import { efkit } from "@efkit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ renderer: lit() })],
});
