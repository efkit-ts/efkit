import type { PluginOption } from "vite";

/**
 * What a renderer adds to the Vite build: its compiler, how the browser mounts the application,
 * and which exports of a component are the server functions its browser code calls. A renderer
 * package exports one, such as `ripple()` from `@efkit/ui-platform-ripple/vite`.
 */
export interface UiViteRenderer {
  /** The Vite plugins that compile the renderer's component files. */
  readonly plugins: readonly PluginOption[];
  /** The extension of a component file, without the dot: `tsrx`. */
  readonly extension: string;
  /** The module that exports `registerServerFunctions`, and the renderer's `/router`; the server entry calls the former. */
  readonly runtime: string;
  /**
   * Source of a function from a component module to the server functions it exports, as an
   * object of functions by name. Components that declare none return an empty object.
   */
  readonly componentFunctions: string;
  /** The browser entry's imports, and the Effect that mounts the root module's pages. */
  readonly mount: {
    readonly imports: readonly string[];
    /**
     * Imported before everything else while Vite serves the browser, and never in a build: a
     * renderer's Fast Refresh runtime, which an `index.html` would otherwise carry.
     */
    readonly devImports?: readonly string[];
    /**
     * `services` is the source of an extra `Layer` for the browser's services, which the host
     * provides to every component's Effects, such as the devtools' tracer.
     */
    readonly program: (appExport: string, services?: string) => string;
  };
  /** Packages the application's linked packages must not duplicate. */
  readonly dedupe?: readonly string[];
}
