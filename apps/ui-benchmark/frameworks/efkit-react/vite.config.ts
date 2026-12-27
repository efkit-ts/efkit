import { react } from "@efkit/ui-platform-react/vite";
import { efkit } from "@efkit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ renderer: react() })],
});
