import type { ModuleClass } from "@efkit/core/contracts";
import { uiRootId } from "@efkit/ui-platform";
import { Effect, Layer } from "effect";
import { hydrate } from "ripple";
import { mountUi } from "./mount-ui.js";
import { trackUiPage } from "./track-ui-page.js";
import { UiBrowser } from "./ui-browser.js";

/** What the browser host takes. */
export interface RippleBrowserOptions {
  /** The element the server rendered the page into; by default the UI's root element. */
  readonly target?: HTMLElement;
  /** The browser's services: what components read through `useEffectCallback` and queries. */
  readonly services?: Layer.Layer<never, unknown, never>;
}

/**
 * The browser side of the Ripple runtime, shaped like the server's: the entry provides the host
 * with `RippleBrowser.layer()` and runs `RippleBrowser.mount(AppModule)`, which hydrates the
 * page the server rendered and keeps it alive until the program is interrupted.
 */
export const RippleBrowser = {
  layer(options: RippleBrowserOptions = {}) {
    return Layer.sync(UiBrowser, () => {
      const target = options.target ?? document.getElementById(uiRootId);
      if (!target) {
        throw new Error(`The page has no #${uiRootId} element to mount into`);
      }
      return { target, layer: options.services ?? Layer.empty };
    });
  },
  /** Hydrates the root module's page, routes server-action calls to the platform, and unmounts on interrupt. */
  mount(root: ModuleClass) {
    return Effect.scoped(
      Effect.gen(function* () {
        const { target, layer } = yield* UiBrowser;
        const restore = trackUiPage();
        yield* Effect.addFinalizer(() => Effect.sync(restore));
        const unmount = yield* Effect.tryPromise({
          try: () => mountUi(root, { target, layer }, hydrate),
          catch: (error) => error,
        });
        yield* Effect.addFinalizer(() => Effect.sync(unmount));
        return yield* Effect.never;
      }),
    );
  },
};
