import type { Layer } from "effect";
import { Context } from "effect";

/** What the browser hosts a page with: the element to hydrate and the services components read. */
export interface UiBrowserHost {
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
}

/**
 * The browser's host service, as `UiPlatform` is the server's: `RippleBrowser.layer()` provides
 * it, and `RippleBrowser.mount` reads it.
 */
export class UiBrowser extends Context.Service<UiBrowser, UiBrowserHost>()("efkit/ui/UiBrowser") {}
