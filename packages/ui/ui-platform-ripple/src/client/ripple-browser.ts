import type { ModuleClass } from "@efkit/core/contracts";
import { rootId } from "@efkit/ui-platform";
import { dialogLayer } from "@efkit/ui/dialog";
import { Effect, Layer } from "effect";
import { hydrate } from "ripple";
import { mountUi } from "./mount-ui.js";
import { trackPage } from "./track-ui-page.js";
import { Browser } from "./ui-browser.js";

/** What the browser host takes. */
export interface RippleBrowserOptions {
  /** The element the server rendered the page into; by default the UI's root element. */
  readonly target?: HTMLElement;
  /** The browser's services: what components read from the environment. */
  readonly services?: Layer.Layer<never, unknown, never>;
}

/**
 * The browser side of the Ripple runtime, shaped like the server's: the entry provides the host
 * with `RippleBrowser.layer()` and runs `RippleBrowser.mount(AppModule)`, which hydrates the
 * page the server rendered and keeps it alive until the program is interrupted.
 */
export const RippleBrowser = {
  layer(options: RippleBrowserOptions = {}) {
    return Layer.sync(Browser, () => {
      const target = options.target ?? document.getElementById(rootId);
      if (!target) {
        throw new Error(`The page has no #${rootId} element to mount into`);
      }
      return {
        target,
        layer: Layer.merge(dialogLayer, options.services ?? Layer.empty) as Layer.Layer<
          never,
          unknown,
          never
        >,
      };
    });
  },
  /** Hydrates the root module's page, routes server-action calls to the platform, and unmounts on interrupt. */
  mount(root: ModuleClass) {
    return Effect.scoped(
      Effect.gen(function* () {
        const { target, layer } = yield* Browser;
        // The router exists once the page is mounted; an action called before then has nothing to refresh.
        let refresh: (() => Promise<void>) | undefined;
        const restore = trackPage(undefined, () => refresh?.() ?? Promise.resolve());
        yield* Effect.addFinalizer(() => Effect.sync(restore));
        const unmount = yield* Effect.promise(() =>
          mountUi(
            root,
            {
              target,
              layer,
              onRouter: (router) => {
                refresh = () => router.refresh();
              },
            },
            hydrate,
          ),
        );
        yield* Effect.addFinalizer(() => Effect.sync(unmount));
        return yield* Effect.never;
      }),
    );
  },
};
