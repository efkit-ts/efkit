import type { ModuleClass, ModuleUse } from "@efkit/core/contracts";
import type { Layer } from "effect";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { createRoutes, matchRoute, readPlan, type UiModuleOptions } from "@efkit/ui-platform";
import {
  clientErrorView,
  clientView,
  createClientEnvironment,
  readUiPayload,
} from "@efkit/ui-platform/hydration";
import { createUiRouter } from "@efkit/ui-platform/router";
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { createCells } from "../services/cells.js";
import { Document } from "../services/document.js";
import { RouterContext } from "../services/router-context.js";
import { ViewRoot } from "../services/view-root.js";
import { createViewStore } from "../services/view-store.js";
import { pageRefresh } from "./page-refresh.js";

/** What mounting a page takes: where the server rendered it, the browser's services, and the ways of the router. */
export interface MountOptions {
  /** The element the server rendered the page into; its document is hydrated. */
  readonly target: HTMLElement;
  readonly layer: Layer.Layer<never, unknown, never>;
  /** Fetches the pages a navigation shows; by default the browser's `fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** Shows a page by a full load; by default the window's `location.assign`. */
  readonly fullLoad?: (target: URL) => void;
  /** Called once with the router, for what needs to move the page from outside a component. */
  readonly onRouter?: (router: { refresh(): Promise<void> }) => void;
}

/**
 * Hydrates the page a browser is on and keeps it current: the server's payload and the module
 * graph give the view, the shared router moves it, and each navigation sets the store the tree
 * reads. Returns what unmounts the page and disposes what it held.
 */
export async function mountUi(root: ModuleClass, options: MountOptions): Promise<() => void> {
  const doc = options.target.ownerDocument;
  const payload = readUiPayload(doc);
  const graph = inspectModuleGraph(root, metadata.snapshot());
  const plan = readPlan(
    graph.uses.filter((use): use is ModuleUse<UiModuleOptions> =>
      Array.isArray((use.options as UiModuleOptions | undefined)?.routes),
    ),
    graph.metadata,
  );
  const match = matchRoute(createRoutes(plan.routes), payload.path);
  if (!match && !payload.error) {
    throw new Error(`No page matches ${payload.path}`);
  }
  const environment = await createClientEnvironment(options.layer);
  // An error page is the root's own declaration at the path of a request no page matched.
  const view = payload.error
    ? clientErrorView(plan, root, { ...payload, error: payload.error }, environment)
    : clientView(plan, match!, payload, environment);
  const store = createViewStore(view);
  const cells = createCells();
  const router = createUiRouter({
    plan,
    route: store,
    cell: cells.cell,
    environment,
    initial: payload,
    window: (doc.defaultView ?? window) as Window & typeof globalThis,
    fetch: options.fetch,
    fullLoad: options.fullLoad,
  });
  options.onRouter?.(router);
  const forget = pageRefresh.track(() => router.refresh());
  const host = hydrateRoot(
    doc,
    createElement(
      RouterContext,
      { value: { router, cells } },
      // The server wrote the document's language; hydrating with it keeps `<html lang>`.
      createElement(
        Document,
        { lang: doc.documentElement.getAttribute("lang") ?? undefined },
        createElement(ViewRoot, { store }),
      ),
    ),
  );
  return () => {
    forget();
    router.dispose();
    host.unmount();
    void environment.dispose();
  };
}
