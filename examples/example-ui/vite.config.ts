import { ripple } from "@efkit/ui-platform-ripple/vite";
import { efkit } from "@efkit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ renderer: ripple(), styles: ["src/styles.css"] }), tailwindcss()],
});
