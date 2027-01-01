import type { UiDocument, UiPlatformContract, UiView } from "@efkit/ui-platform";
import { serverFunctionRegistry } from "@efkit/ui-platform";
import { getCss, render } from "ripple/server";
import type { RippleServerFunctions } from "./ripple-actions.js";
import { rippleActions } from "./ripple-actions.js";
import { rippleRoot } from "./ripple-root.js";
import { rippleStream } from "./ripple-stream.js";

/** What the Ripple platform takes, beside the server functions the build registered. */
export interface RippleUiPlatformOptions {
  /**
   * Stream each page: the shell goes out as soon as it is built, and a `@try` block still waiting on a server action
   * follows when it settles. Without it a page is sent once everything has settled.
   */
  readonly streaming?: boolean;
  /** More server functions, by root-relative path: the `__efkitInline` exports of compiled `.tsrx` modules. */
  readonly serverFunctions?: RippleServerFunctions;
  /** The document's language, written as `<html lang>`. */
  readonly lang?: string;
}

/**
 * The Ripple component runtime as a UI platform: `ripple/server` renders the page and `@try` blocks
 * give suspense, and Ripple's own handler decodes and runs the server functions.
 */
export function rippleUiPlatform(options: RippleUiPlatformOptions = {}): UiPlatformContract {
  return {
    ...(options.lang ? { lang: options.lang } : {}),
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
    call: rippleActions({ ...serverFunctionRegistry.all(), ...options.serverFunctions }),
  };
}
