import type { ResolvedEfkitOptions } from "../types/efkit-options.js";

/**
 * The browser entry: the styles, then the root module's pages mounted over the server's markup.
 * In development with `devtools`, the browser's runtime also streams its spans and metrics to the
 * Effect devtools, which the server's runtime does from `main`. What the renderer needs only
 * while Vite serves the browser is imported first, before any component module runs.
 */
export function clientEntry(options: ResolvedEfkitOptions, development = false): string {
  const styles = options.styles.map((style) => `import ${JSON.stringify(style)};`);
  const devImports = (development ? (options.renderer.mount.devImports ?? []) : []).map(
    (source) => `import ${JSON.stringify(source)};`,
  );
  if (options.client !== undefined) {
    return [
      ...devImports,
      ...(development ? [] : styles),
      `import ${JSON.stringify(options.client)};`,
    ].join("\n");
  }
  const devtools = development ? options.devtools : undefined;
  return [
    ...devImports,
    ...styles,
    `import { BrowserRuntime } from "@effect/platform-browser";`,
    ...(devtools ? [`import { DevTools } from "effect/devtools";`] : []),
    ...options.renderer.mount.imports,
    `import { ${options.appExport} } from ${JSON.stringify(options.app)};`,
    `BrowserRuntime.runMain(${options.renderer.mount.program(
      options.appExport,
      devtools ? `DevTools.layer(${JSON.stringify(devtools)})` : undefined,
    )});`,
  ].join("\n");
}
