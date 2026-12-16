/** The browser's router: where the page is, and the ways to move it. */
export interface UiRouter {
  /** The address the page shows. Reactive: a component that reads it updates when it changes. */
  readonly url: URL;
  /** The route parameters of the page shown. Reactive. */
  readonly params: Readonly<Record<string, string>>;
  /** The query of the address, as `url.searchParams`. Reactive. */
  readonly query: URLSearchParams;
  /**
   * Moves to an address. A page of this application is fetched and swapped in with the layouts
   * it shares kept mounted; anything else, such as another origin or an error page, is a full load.
   * Resolves once the page has changed.
   */
  navigate(href: string, options?: { readonly replace?: boolean }): Promise<void>;
  /**
   * Fetches the page again, as the server renders it now: the page starts over, and a layout whose
   * data changed does too, while a layout whose data did not keeps its state. Resolves once done.
   */
  refresh(): Promise<void>;
  back(): void;
  forward(): void;
}
