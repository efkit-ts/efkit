import type { Layer } from "effect";
import * as Context from "effect/Context";

/** What the browser hosts a page with: the element to hydrate and the services components read. */
export interface BrowserHost {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
}

/**
 * The browser's host service, as `UiPlatform` is the server's: `RippleBrowser.layer()` provides
 * it, and `RippleBrowser.mount` reads it.
 */
export class Browser extends Context.Service<Browser, BrowserHost>()("efkit/ui/Browser") {}
