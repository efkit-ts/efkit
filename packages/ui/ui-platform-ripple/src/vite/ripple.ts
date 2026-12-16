import type { UiViteRenderer } from "@efkit/vite";
import { ripple as rippleCompiler } from "@ripple-ts/vite-plugin";
import { actionStubs } from "./action-stubs.js";
import { inlineActionPrefix } from "./inline-action-name.js";
import { inlineActionsPlugin } from "./inline-actions-plugin.js";
import { lazyPropsPlugin } from "./lazy-props-plugin.js";
import { svgComponentsPlugin } from "./svg-components-plugin.js";

/**
 * Ripple as the renderer of an Efkit UI application: `efkit({ renderer: ripple() })` in
 * `vite.config.ts`. It compiles `.tsrx`, keeps each `"use server"` function on the server, and
 * mounts the application with `RippleBrowser`.
 */
export function ripple(): UiViteRenderer {
  return {
    plugins: [
      inlineActionsPlugin(),
      lazyPropsPlugin(),
      svgComponentsPlugin(),
      ...rippleCompiler({ excludeRippleExternalModules: true }),
    ],
    extension: "tsrx",
    runtime: "@efkit/ui-platform-ripple",
    // Ripple's `module server` functions, and the functions `"use server"` took out of a component.
    componentFunctions: `(module) => ({
  ...module._$_server_$_,
  ...Object.fromEntries(Object.entries(module).filter(([name]) => name.startsWith(${JSON.stringify(inlineActionPrefix)}))),
})`,
    stubs: actionStubs,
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
