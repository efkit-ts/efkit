import { react } from "@efkit/ui-platform-react/vite";
import { efkit } from "@efkit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    efkit({
      renderer: react(),
      client: "src/client.ts",
      styles: ["src/assets/styles.css", "src/assets/components.css"],
    }),
    tailwindcss(),
  ],
});
