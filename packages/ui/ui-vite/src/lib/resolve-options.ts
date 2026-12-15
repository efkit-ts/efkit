import type { EfkitOptions, ResolvedEfkitOptions } from "../types/efkit-options.js";

/** A root-relative URL, the form Vite resolves against its root: `./src/a.ts` becomes `/src/a.ts`. */
const rootUrl = (path: string) => `/${path.replace(/^\.?\/+/, "")}`;

export function resolveOptions(options: EfkitOptions): ResolvedEfkitOptions {
  return {
    renderer: options.renderer,
    main: rootUrl(options.main ?? "src/main.ts"),
    app: rootUrl(options.app ?? "src/app.ts"),
    appExport: options.appExport ?? "AppModule",
    client: options.client === undefined ? undefined : rootUrl(options.client),
    serverOnly: options.serverOnly ?? [],
    styles: (options.styles ?? []).map(rootUrl),
  };
}
