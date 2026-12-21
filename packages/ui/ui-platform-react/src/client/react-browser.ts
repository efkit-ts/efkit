import type { ModuleClass } from "@efkit/core/contracts";
import { rootId } from "@efkit/ui-platform";
import { dialogLayer } from "@efkit/ui/dialog";
import { Effect, Layer } from "effect";
import { Browser } from "./browser.js";
import { mountUi } from "./mount-ui.js";

/** What the browser host takes. */
export interface ReactBrowserOptions {
  /** The element the server rendered the page into; by default the UI's root element. */
  readonly target?: HTMLElement;
  /** The browser's services: what components read from the environment. */
  readonly services?: Layer.Layer<never, unknown, never>;
}

/**
 * The element the page hydrates into. The entry script may be loaded asynchronously and run
 * before the document is parsed, so the UI's root element is waited for until then.
 */
async function rootElement(target: HTMLElement | undefined): Promise<HTMLElement> {
  const doc = globalThis.document;
  if (target) {
    return target;
  }
  if (doc.readyState === "loading") {
    await new Promise((resolve) =>
      doc.addEventListener("DOMContentLoaded", resolve, { once: true }),
    );
  }
  const found = doc.getElementById(rootId);
  if (!found) {
    throw new Error(`The page has no #${rootId} element to mount into`);
  }
  return found;
}

/**
 * The browser side of the React runtime, shaped like the server's: the entry provides the host
 * with `ReactBrowser.layer()` and runs `ReactBrowser.mount(AppModule)`, which hydrates the page
 * the server rendered and keeps it alive until the program is interrupted.
 */
export const ReactBrowser = {
  layer(options: ReactBrowserOptions = {}) {
    return Layer.effect(
      Browser,
      Effect.map(
        Effect.promise(() => rootElement(options.target)),
        (target) => ({
          target,
          layer: Layer.merge(dialogLayer, options.services ?? Layer.empty) as Layer.Layer<
            never,
            unknown,
            never
          >,
        }),
      ),
    );
  },
  /** Hydrates the root module's page, and unmounts it on interrupt. */
  mount(root: ModuleClass) {
    return Effect.scoped(
      Effect.gen(function* () {
        const { target, layer } = yield* Browser;
        const unmount = yield* Effect.promise(() => mountUi(root, { target, layer }));
        yield* Effect.addFinalizer(() => Effect.sync(unmount));
        return yield* Effect.never;
      }),
    );
  },
};
