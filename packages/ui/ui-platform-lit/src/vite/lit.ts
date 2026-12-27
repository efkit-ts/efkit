import type { UiViteRenderer } from "@efkit/vite";
import { inlineActionPrefix } from "@efkit/vite";
import { litInlineActions } from "./lit-inline-actions.js";

/** Lit as the renderer of an Efkit UI application. */
export function lit(): UiViteRenderer {
  return {
    plugins: [litInlineActions()],
    extension: "ts",
    runtime: "@efkit/ui-platform-lit",
    componentFunctions: `(module) => Object.fromEntries(Object.entries(module).filter(([name]) => name.startsWith(${JSON.stringify(inlineActionPrefix)})))`,
    mount: {
      imports: [
        `import "@efkit/ui-platform-lit/hydrate-support";`,
        `import { LitBrowser } from "@efkit/ui-platform-lit/hydration";`,
        `import { Effect } from "effect";`,
      ],
      program: (appExport, services) =>
        `LitBrowser.mount(${appExport}).pipe(Effect.provide(LitBrowser.layer(${
          services ? `{ services: ${services} }` : ""
        })))`,
    },
    dedupe: ["lit", "lit-html", "lit-element", "@lit/reactive-element"],
  };
}
