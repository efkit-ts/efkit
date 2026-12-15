import type { UiEnvironment, UiPlan } from "@efkit/ui-platform";
import { createUiRoutes, matchUiRoute } from "@efkit/ui-platform";
import { tracked } from "ripple/internal/client";
import type { UiRouter } from "../services/ui-router.js";
import type { UiRoute } from "./ui-route.js";
import { linkTarget } from "./link-target.js";
import { uiClientView } from "./ui-client-view.js";
import { readUiPayload, type UiPayload } from "./ui-payload.js";

export interface CreateUiRouterOptions {
  readonly plan: UiPlan;
  readonly route: UiRoute;
  readonly environment: UiEnvironment;
  /** What the server rendered into the page the router starts on. */
  readonly initial: UiPayload;
  readonly window?: Window & typeof globalThis;
  /** Fetches another page; by default the browser's `fetch`, looked up per call. */
  readonly fetch?: typeof globalThis.fetch | undefined;
}

/** A router over a mounted route, and the function that detaches its listeners. */
export function createUiRouter(options: CreateUiRouterOptions): UiRouter & { dispose(): void } {
  const { plan, route, environment } = options;
  const win = options.window ?? window;
  const routes = createUiRoutes(plan.routes);
  const url = tracked(new URL(win.location.href));
  const params = tracked(options.initial.params);
  let pending: AbortController | undefined;

  /** Swaps in the page at `target`; `false` when only a full load can show it. */
  async function show(target: URL, signal: AbortSignal): Promise<boolean> {
    const fetcher = options.fetch ?? globalThis.fetch;
    const response = await fetcher(target, {
      headers: { accept: "text/html" },
      credentials: "same-origin",
      signal,
    });
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("text/html")) {
      return false;
    }
    const page = new win.DOMParser().parseFromString(await response.text(), "text/html");
    const payload = readUiPayload(page);
    const match = payload.error ? undefined : matchUiRoute(routes, payload.path);
    if (!match || signal.aborted) {
      return signal.aborted;
    }
    route.set(uiClientView(plan, match, payload, environment));
    params.value = payload.params;
    win.document.title = page.title;
    return true;
  }

  async function go(target: URL, change: ((target: URL) => void) | undefined): Promise<void> {
    pending?.abort();
    const controller = (pending = new AbortController());
    let shown = false;
    try {
      shown = await show(target, controller.signal);
    } catch {
      shown = false;
    }
    if (controller.signal.aborted) {
      return;
    }
    if (!shown) {
      win.location.assign(target);
      return;
    }
    change?.(target);
    url.value = target;
  }

  const onClick = (event: MouseEvent) => {
    const target = linkTarget(event, win.location);
    if (target) {
      event.preventDefault();
      void navigate(target.href);
    }
  };
  const onPop = () => void go(new URL(win.location.href), undefined);
  win.document.addEventListener("click", onClick);
  win.addEventListener("popstate", onPop);

  async function navigate(href: string, navigation: { replace?: boolean } = {}): Promise<void> {
    const target = new URL(href, win.location.href);
    if (target.origin !== win.location.origin) {
      win.location.assign(target);
      return;
    }
    await go(target, (next) => {
      if (navigation.replace) {
        win.history.replaceState(null, "", next);
      } else {
        win.history.pushState(null, "", next);
      }
      if (next.hash === "") {
        win.scrollTo?.(0, 0);
      }
    });
  }

  return {
    get url() {
      return url.value;
    },
    get params() {
      return params.value;
    },
    get query() {
      return url.value.searchParams;
    },
    navigate,
    back: () => win.history.back(),
    forward: () => win.history.forward(),
    dispose() {
      pending?.abort();
      win.document.removeEventListener("click", onClick);
      win.removeEventListener("popstate", onPop);
    },
  };
}
