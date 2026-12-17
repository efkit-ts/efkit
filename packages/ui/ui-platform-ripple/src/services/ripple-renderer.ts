import type { UiDocument, UiPlatformContract, UiView } from "@efkit/ui-platform";
import { getCss, render } from "ripple/server";
import { rippleRoot } from "./ripple-root.js";
import { rippleStream } from "./ripple-stream.js";

/** What the Ripple platform takes. */
export interface RippleUiPlatformOptions {
  /**
   * Stream each page: the shell goes out as soon as it is built, and a `@try` block still pending
   * follows when it settles. Without it a page is sent once everything has settled.
   */
  readonly streaming?: boolean;
}

/**
 * The Ripple component runtime as a UI platform: `ripple/server` renders the page and `@try` blocks
 * give suspense.
 */
export function rippleUiPlatform(options: RippleUiPlatformOptions = {}): UiPlatformContract {
  return {
    render(view: UiView, signal: AbortSignal): Promise<UiDocument> {
      return render(rippleRoot(view), { signal }).then(({ head, body, css, topLevelError }) => {
        if (topLevelError) {
          throw topLevelError;
        }
        const styles = getCss(css);
        return {
          head: styles ? `${head}\n<style data-ripple-ssr>${styles}</style>` : head,
          body,
        };
      });
    },
    ...(options.streaming ? { stream: rippleStream } : {}),
  };
}
