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
  /** Packages whose decorators the browser build removes, besides `@efkit/http` and `@efkit/events`. */
  readonly serverOnly?: readonly string[];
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
  readonly styles: readonly string[];
}
