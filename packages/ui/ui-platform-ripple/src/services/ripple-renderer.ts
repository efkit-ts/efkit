import type { UiDocument, UiPlatformContract, UiView } from "@efkit/ui-platform";
import { getCss, render } from "ripple/server";
import type { RippleServerFunctions } from "./ripple-actions.js";
import { rippleActions } from "./ripple-actions.js";
import { rippleRoot } from "./ripple-root.js";
import { serverFunctionRegistry } from "./server-function-registry.js";

/** What the Ripple platform takes, beside the server functions the build registered. */
export interface RippleUiPlatformOptions {
  /** More server functions, by root-relative path: `_$_server_$_` of a `.tsrx` module with `module server`, or an action module. */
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
    call: rippleActions({ ...serverFunctionRegistry.all(), ...options.serverFunctions }),
  };
}
