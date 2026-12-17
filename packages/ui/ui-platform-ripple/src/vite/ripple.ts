import type { UiViteRenderer } from "@efkit/vite";
import { ripple as rippleCompiler } from "@ripple-ts/vite-plugin";
import { lazyPropsPlugin } from "./lazy-props-plugin.js";
import { svgComponentsPlugin } from "./svg-components-plugin.js";

/**
 * Ripple as the renderer of an Efkit UI application: `efkit({ renderer: ripple() })` in
 * `vite.config.ts`. It compiles `.tsrx` and mounts the application with `RippleBrowser`.
 */
export function ripple(): UiViteRenderer {
  return {
    plugins: [
      lazyPropsPlugin(),
      svgComponentsPlugin(),
      ...rippleCompiler({ excludeRippleExternalModules: true }),
    ],
    extension: "tsrx",
    runtime: "@efkit/ui-platform-ripple",
    mount: {
      imports: [
        `import { RippleBrowser } from "@efkit/ui-platform-ripple/client";`,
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
