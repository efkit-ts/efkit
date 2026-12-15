import type { ResolvedEfkitOptions } from "../types/efkit-options.js";

/** The browser entry: the styles, then the root module's pages mounted over the server's markup. */
export function clientEntry(options: ResolvedEfkitOptions): string {
  const styles = options.styles.map((style) => `import ${JSON.stringify(style)};`);
  return [
    ...styles,
    `import { BrowserRuntime } from "@effect/platform-browser";`,
    `import { RippleBrowser } from "@efkit/ui-platform-ripple/client";`,
    `import { Effect } from "effect";`,
    `import { ${options.appExport} } from ${JSON.stringify(options.app)};`,
    `BrowserRuntime.runMain(RippleBrowser.mount(${options.appExport}).pipe(Effect.provide(RippleBrowser.layer())));`,
  ].join("\n");
}
