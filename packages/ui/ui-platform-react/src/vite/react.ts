import type { UiViteRenderer } from "@efkit/vite";
import type { PluginOption } from "vite";
import { inlineActionPrefix } from "@efkit/vite";
import reactPlugin from "@vitejs/plugin-react";
import { reactInlineActions } from "./react-inline-actions.js";

/** The options of {@link react}. */
export interface ReactRendererOptions {
  /** The extension of the component files, without the dot. Defaults to `tsx`. */
  readonly extension?: string;
  /**
   * The Vite plugin that compiles a component file of another `extension` into React JavaScript,
   * such as `tsrxReact()` from `@tsrx/vite-plugin-react` for `.tsrx`. It runs before the
   * compilation of the hooks and before Fast Refresh.
   */
  readonly plugin?: PluginOption;
}

/**
 * React as the renderer of an Efkit UI application: `efkit({ renderer: react() })` in
 * `vite.config.ts`. It compiles `.tsx`, or the files of another `extension` through `plugin`,
 * compiles `useDispatcher` and `useServerAction` calls into server functions that stay on the
 * server, and mounts the application with `ReactBrowser`. Fast Refresh covers the component files
 * of either extension.
 */
export function react({ extension = "tsx", plugin }: ReactRendererOptions = {}): UiViteRenderer {
  const compiled = extension === "tsx" ? undefined : new RegExp(`\\.${extension}$`);
  return {
    plugins: compiled
      ? [
          plugin,
          reactInlineActions(new RegExp(`\\.(?:[cm]?tsx?|${extension})$`)),
          // The files plugin-react includes are the ones Vite's Oxc transform registers for Fast Refresh.
          reactPlugin({ include: [/\.[tj]sx?$/, compiled] }),
        ]
      : [plugin, reactInlineActions(), reactPlugin()],
    extension,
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
