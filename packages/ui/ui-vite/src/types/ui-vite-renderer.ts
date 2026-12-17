import type { PluginOption } from "vite";

/**
 * What a renderer adds to the Vite build: its compiler and how the browser mounts the
 * application. A renderer package exports one, such as `ripple()` from
 * `@efkit/ui-platform-ripple/vite`.
 */
export interface UiViteRenderer {
  /** The Vite plugins that compile the renderer's component files. */
  readonly plugins: readonly PluginOption[];
  /** The extension of a component file, without the dot: `tsrx`. */
  readonly extension: string;
  /** The renderer's package, which exports its `/router`. */
  readonly runtime: string;
  /** The browser entry's imports, and the Effect that mounts the root module's pages. */
  readonly mount: {
    readonly imports: readonly string[];
    /**
     * `services` is the source of an extra `Layer` for the browser's services, which the host
     * provides to every component's Effects, such as the devtools' tracer.
     */
    readonly program: (appExport: string, services?: string) => string;
  };
  /** Packages the application's linked packages must not duplicate. */
  readonly dedupe?: readonly string[];
}
