import { efkit } from "@efkit/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [efkit({ styles: ["src/styles.css"] }), tailwindcss()],
});
