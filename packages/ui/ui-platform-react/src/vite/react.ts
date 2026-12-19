import type { UiViteRenderer } from "@efkit/vite";
import { inlineActionPrefix } from "@efkit/vite";
import reactPlugin from "@vitejs/plugin-react";
import { reactInlineActions } from "./react-inline-actions.js";

/**
 * React as the renderer of an Efkit UI application: `efkit({ renderer: react() })` in
 * `vite.config.ts`. It compiles `.tsx`, compiles `useDispatcher` and `useServerAction` calls into
 * server functions that stay on the server, and mounts the application with `ReactBrowser`.
 */
export function react(): UiViteRenderer {
  return {
    plugins: [reactInlineActions(), reactPlugin()],
    extension: "tsx",
    runtime: "@efkit/ui-platform-react",
    // The server functions the hooks compiled into each component.
    componentFunctions: `(module) => Object.fromEntries(Object.entries(module).filter(([name]) => name.startsWith(${JSON.stringify(inlineActionPrefix)})))`,
    mount: {
      imports: [
        `import { ReactBrowser } from "@efkit/ui-platform-react/hydration";`,
        `import { Effect } from "effect";`,
      ],
      // The Fast Refresh runtime, which a page's own document carries in place of an `index.html`.
      devImports: ["@vitejs/plugin-react/preamble"],
      program: (appExport, services) =>
        `ReactBrowser.mount(${appExport}).pipe(Effect.provide(ReactBrowser.layer(${
          services ? `{ services: ${services} }` : ""
        })))`,
    },
    dedupe: ["react", "react-dom"],
  };
}
