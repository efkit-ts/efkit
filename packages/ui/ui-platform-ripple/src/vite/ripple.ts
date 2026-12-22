import type { UiViteRenderer } from "@efkit/vite";
import { inlineActionPrefix } from "@efkit/vite";
import { ripple as rippleCompiler } from "@ripple-ts/vite-plugin";
import { lazyPropsPlugin } from "./lazy-props-plugin.js";
import { rippleInlineActions } from "./ripple-inline-actions.js";
import { svgComponentsPlugin } from "./svg-components-plugin.js";

/**
 * Ripple as the renderer of an Efkit UI application: `efkit({ renderer: ripple() })` in
 * `vite.config.ts`. It compiles `.tsrx`, compiles `useDispatcher` and `useServerAction` calls into server functions that
 * stay on the server, and mounts the application with `RippleBrowser`.
 */
export function ripple(): UiViteRenderer {
  return {
    plugins: [
      rippleInlineActions(),
      lazyPropsPlugin(),
      svgComponentsPlugin(),
      ...rippleCompiler({ excludeRippleExternalModules: true }),
    ],
    extension: "tsrx",
    runtime: "@efkit/ui-platform-ripple",
    // The server functions the hooks compiled into each component.
    componentFunctions: `(module) => Object.fromEntries(Object.entries(module).filter(([name]) => name.startsWith(${JSON.stringify(inlineActionPrefix)})))`,
    mount: {
      imports: [
        `import { RippleBrowser } from "@efkit/ui-platform-ripple/hydration";`,
        `import { Effect } from "effect";`,
      ],
      program: (appExport, services) =>
        `RippleBrowser.mount(${appExport}).pipe(Effect.provide(RippleBrowser.layer(${
          services ? `{ services: ${services} }` : ""
        })))`,
    },
    dedupe: ["ripple"],
  };
}
