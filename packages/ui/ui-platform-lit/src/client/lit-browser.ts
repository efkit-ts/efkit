import type { ModuleClass } from "@efkit/core/contracts";
import { rootId } from "@efkit/ui-platform";
import { Effect, Layer } from "effect";
import { Browser } from "./browser.js";
import { mountUi } from "./mount-ui.js";

/** What the browser host takes. */
export interface LitBrowserOptions {
  readonly target?: HTMLElement;
  readonly services?: Layer.Layer<never, unknown, never>;
}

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

/** The browser side of the Lit runtime: hydrates the page the server rendered. */
export const LitBrowser = {
  layer(options: LitBrowserOptions = {}) {
    return Layer.effect(
      Browser,
      Effect.map(
        Effect.promise(() => rootElement(options.target)),
        (target) => ({
          target,
          layer: options.services ?? Layer.empty,
        }),
      ),
    );
  },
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
