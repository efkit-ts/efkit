import type { UiRendererContract, UiView } from "@efkit/ui-platform";
import { getCss, render } from "ripple/server";
import { rippleRoot } from "./ripple-root.js";

/** Renders a page with Ripple: `ripple/server` renders it, `@try` blocks give suspense. */
export class RippleRenderer implements UiRendererContract {
  async render(view: UiView, signal: AbortSignal) {
    const { head, body, css, topLevelError } = await render(rippleRoot(view), { signal });
    if (topLevelError) {
      throw topLevelError;
    }
    const styles = getCss(css);
    return {
      head: styles ? `${head}\n<style data-ripple-ssr>${styles}</style>` : head,
      body,
    };
  }
}
