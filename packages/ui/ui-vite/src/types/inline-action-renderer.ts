/** What a renderer gives the compile step of `useDispatcher` and `useServerAction`; everything else in it is the same for every renderer. */
export interface InlineActionRenderer {
  /** The modules a component imports its hooks from. */
  readonly hookSources: readonly string[];
  /** Added at the top of a browser module that calls a server function; ends with a newline. */
  readonly clientImport: string;
  /**
   * The browser's call of the server function with this hash, as an expression: a function of the
   * action and an optional `AbortSignal` for an `action`, a function of the arguments for a `function`.
   */
  readonly stub: (hash: string, kind: "action" | "function") => string;
}
