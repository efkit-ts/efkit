import type { UiDocument, UiPlatformContract, UiView } from "@efkit/ui-platform";
import { getCss, render } from "ripple/server";
import type { RippleServerFunctions } from "./ripple-actions.js";
import { rippleActions } from "./ripple-actions.js";
import { rippleRoot } from "./ripple-root.js";

/** What the Ripple platform takes: the server functions the application's components call. */
export interface RippleUiPlatformOptions {
  /** The `_$_server_$_` export of each `.tsrx` module with `module server`, by root-relative path. */
  readonly serverFunctions?: RippleServerFunctions;
}

/**
 * The Ripple component runtime as a UI platform: `ripple/server` renders the page, `@try` blocks
 * give suspense, and Ripple's own handler decodes and runs the server functions.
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
    call: rippleActions(options.serverFunctions ?? {}),
  };
}
