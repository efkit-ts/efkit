import type { Layer } from "effect";
import { Context } from "effect";

/** What the browser hosts a page with: the element the server rendered into, and the services components read. */
export interface BrowserHost {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
}

/**
 * The browser's host service, as `UiPlatform` is the server's: `ReactBrowser.layer()` provides
 * it, and `ReactBrowser.mount` reads it.
 */
export class Browser extends Context.Service<Browser, BrowserHost>()("efkit/ui/ReactBrowser") {}
