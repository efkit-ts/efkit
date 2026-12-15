import type { ResolvedEfkitOptions } from "../types/efkit-options.js";

/** The browser entry: the styles, then the root module's pages mounted over the server's markup. */
export function clientEntry(options: ResolvedEfkitOptions): string {
  const styles = options.styles.map((style) => `import ${JSON.stringify(style)};`);
  return [
    ...styles,
    `import { BrowserRuntime } from "@effect/platform-browser";`,
    ...options.renderer.mount.imports,
    `import { ${options.appExport} } from ${JSON.stringify(options.app)};`,
    `BrowserRuntime.runMain(${options.renderer.mount.program(options.appExport)});`,
  ].join("\n");
}
