import { dirname } from "node:path/posix";
import type { EfkitOptions, ResolvedEfkitOptions } from "../types/efkit-options.js";

/** A root-relative URL, the form Vite resolves against its root: `./src/a.ts` becomes `/src/a.ts`. */
const rootUrl = (path: string) => `/${path.replace(/^\.?\/+/, "")}`;

/** Where the Effect devtools listen unless told otherwise. */
const defaultDevtools = "ws://localhost:34437";

function devtoolsUrl(devtools: EfkitOptions["devtools"]): string | undefined {
  if (devtools === undefined || devtools === false) {
    return undefined;
  }
  return devtools === true ? defaultDevtools : (devtools.url ?? defaultDevtools);
}

export function resolveOptions(options: EfkitOptions): ResolvedEfkitOptions {
  return {
    renderer: options.renderer,
    main: rootUrl(options.main ?? "src/main.ts"),
    app: rootUrl(options.app ?? "src/app.ts"),
    appExport: options.appExport ?? "AppModule",
    client: options.client === undefined ? undefined : rootUrl(options.client),
    serverOnly: options.serverOnly ?? [],
    browserSafe: options.browserSafe ?? [],
    devtools: devtoolsUrl(options.devtools),
    routeTypes:
      options.routeTypes === false
        ? undefined
        : rootUrl(options.routeTypes ?? `${dirname(options.app ?? "src/app.ts")}/routes.gen.ts`),
    styles: (options.styles ?? []).map(rootUrl),
  };
}
