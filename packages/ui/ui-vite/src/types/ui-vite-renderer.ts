import type { PluginOption } from "vite";

/**
 * What a renderer adds to the Vite build: its compiler, how the browser mounts the application,
 * and how an action module is called from the browser. A renderer package exports one, such as
 * `ripple()` from `@efkit/ui-platform-ripple/vite`.
 */
export interface UiViteRenderer {
  /** The Vite plugins that compile the renderer's component files. */
  readonly plugins: readonly PluginOption[];
  /** The extension of a component file, without the dot: `tsrx`. */
  readonly extension: string;
  /** The module that exports `registerServerFunctions`; the server entry calls it. */
  readonly runtime: string;
  /**
   * Source of a function from a component module to the server functions it declares, as an
   * object of functions by name. Components that declare none return an empty object.
   */
  readonly componentFunctions: string;
  /** What the browser gets in place of an action file: a call for each exported name. */
  readonly stubs: (path: string, names: readonly string[]) => string;
  /** The browser entry's imports, and the Effect that mounts the root module's pages. */
  readonly mount: {
    readonly imports: readonly string[];
    readonly program: (appExport: string) => string;
  };
  /**
   * The browser's entry for each package of the renderer whose main entry also holds its server,
   * such as `"@efkit/ui-platform-ripple": "@efkit/ui-platform-ripple/client"`.
   */
  readonly browser?: Readonly<Record<string, string>>;
  /** Packages the application's linked packages must not duplicate. */
  readonly dedupe?: readonly string[];
  /** Packages whose server half a component may import for its hooks; the browser leaves them out. */
  readonly serverOnly?: readonly string[];
}
