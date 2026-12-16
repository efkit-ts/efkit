import type { UiViteRenderer } from "./ui-vite-renderer.js";

/** What `efkit()` takes; every path is relative to the Vite root. */
export interface EfkitOptions {
  /** The renderer that compiles the components, such as `ripple()` from `@efkit/ui-platform-ripple/vite`. */
  readonly renderer: UiViteRenderer;
  /** The server entry: the module that creates and runs the application. Default `src/main.ts`. */
  readonly main?: string;
  /** The module that exports the application's root module. Default `src/app.ts`. */
  readonly app?: string;
  /** The root module's export name. Default `AppModule`. */
  readonly appExport?: string;
  /** The browser entry; by default one is generated, mounting the root module's pages. */
  readonly client?: string;
  /**
   * Packages whose decorators the browser build removes, besides the `@efkit/*` packages that do
   * not say they run in the browser, which it removes without being told.
   */
  readonly serverOnly?: readonly string[];
  /** Packages whose decorators the browser build keeps, though it would remove them. */
  readonly browserSafe?: readonly string[];
  /**
   * Streams the browser runtime's spans and metrics to the Effect devtools while `vite` serves the
   * application, to `ws://localhost:34437` or the URL given. Not part of `vite build`. The server's
   * runtime connects from `main` with `DevTools.layer()`.
   */
  readonly devtools?: boolean | { readonly url?: string };
  /**
   * Where `@efkit/vite` writes the declaration file that registers the application's routes with
   * the router, so `useRouter().route` is typed. Default `routes.gen.ts` beside the root module;
   * `false` writes none. `efkit-routes` writes it without the dev server.
   */
  readonly routeTypes?: string | false;
  /** Global stylesheets, such as Tailwind's entry, linked by the page and imported by the browser. */
  readonly styles?: readonly string[];
}

export interface ResolvedEfkitOptions {
  readonly renderer: UiViteRenderer;
  readonly main: string;
  readonly app: string;
  readonly appExport: string;
  readonly client: string | undefined;
  readonly serverOnly: readonly string[];
  readonly browserSafe: readonly string[];
  readonly devtools: string | undefined;
  readonly routeTypes: string | undefined;
  readonly styles: readonly string[];
}
