import type { Environment, UiPlan } from "@efkit/ui-platform";
import type { RouteOptions } from "@efkit/ui-platform/router";
import type { Any as AnyRoute } from "effect/ui/Route";
import {
  createRoutes,
  matchRoute,
  navigationHeader,
  payloadNavigation,
  reuseHeader,
  writeReuseKeys,
} from "@efkit/ui-platform";
import { tracked } from "ripple/internal/client";
import type { CurrentOptions, NavigateOptions, Route, Router } from "../services/ui-router.js";
import type { MountedRoute } from "./ui-route.js";
import { isCurrent } from "../services/is-current.js";
import { targetHref } from "../services/target-href.js";
import { linkTarget } from "./link-target.js";
import { clientView } from "./ui-client-view.js";
import { heldLevels } from "./ui-held-levels.js";
import { readUiPayload, type Payload } from "./ui-payload.js";
import { reusedPayload } from "./ui-reused-payload.js";

export interface CreateUiRouterOptions {
  readonly plan: UiPlan;
  readonly route: MountedRoute;
  readonly environment: Environment;
  /** What the server rendered into the page the router starts on. */
  readonly initial: Payload;
  readonly window?: Window & typeof globalThis;
  /** Fetches another page; by default the browser's `fetch`, looked up per call. */
  readonly fetch?: typeof globalThis.fetch | undefined;
}

/** What a payload says about its page's route, as decoded on the server; nothing for an error page. */
const shownOf = (payload: Payload) =>
  payload.error
    ? undefined
    : {
        path: payload.path,
        params: payload.params,
        search: payload.search ?? {},
      };

/** A router over a mounted route, and the function that detaches its listeners. */
export function createUiRouter(
  options: CreateUiRouterOptions,
): Router<Route> & { dispose(): void } {
  const { plan, route, environment } = options;
  const win = options.window ?? window;
  const routes = createRoutes(plan.routes);
  const url = tracked(new URL(win.location.href));
  // The route of the page shown, with what it decoded; an error page has none.
  const shown = tracked(shownOf(options.initial));
  let pending: AbortController | undefined;
  // What the browser shows, with the data of every page in it: the pages a navigation keeps are not loaded again.
  let shownPayload = options.initial;

  /** Fetches the page at `target`: the swap to run once the address has moved, or `undefined` when only a full load can show it. */
  async function load(
    target: URL,
    signal: AbortSignal,
    reuse: boolean,
  ): Promise<(() => void) | undefined> {
    const fetcher = options.fetch ?? globalThis.fetch;
    const held = reuse ? [...heldLevels(plan, shownPayload).keys()] : [];
    // The browser renders the page itself, so it asks for the payload alone; a server that answers
    // with the whole document is read as before.
    const response = await fetcher(target, {
      headers: {
        accept: "text/html",
        [navigationHeader]: payloadNavigation,
        ...(held.length === 0 ? {} : { [reuseHeader]: writeReuseKeys(held) }),
      },
      credentials: "same-origin",
      signal,
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !(type.includes("application/json") || type.includes("text/html"))) {
      return undefined;
    }
    let payload: Payload;
    let title: string | undefined;
    if (type.includes("application/json")) {
      payload = reusedPayload((await response.json()) as Payload, heldLevels(plan, shownPayload));
    } else {
      const page = new win.DOMParser().parseFromString(await response.text(), "text/html");
      payload = readUiPayload(page);
      title = page.title;
    }
    const match = payload.error ? undefined : matchRoute(routes, payload.path);
    if (!match) {
      return undefined;
    }
    return () => {
      shownPayload = payload;
      route.set(clientView(plan, match, payload, environment));
      shown.value = shownOf(payload);
      // The page's own `<head>` sets the title when the browser renders it.
      if (title !== undefined) {
        win.document.title = title;
      }
    };
  }

  async function go(
    target: URL,
    change: ((target: URL) => void) | undefined,
    reuse = true,
  ): Promise<void> {
    pending?.abort();
    const controller = (pending = new AbortController());
    let swap: (() => void) | undefined;
    try {
      swap = await load(target, controller.signal, reuse);
    } catch {
      swap = undefined;
    }
    if (controller.signal.aborted) {
      return;
    }
    if (!swap) {
      win.location.assign(target);
      return;
    }
    // The address moves first: the page's components read it as the page they run in.
    change?.(target);
    swap();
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

  /** A link's address, an `href` built from a path, or a route constructor and its argument. */
  async function move(
    to: string | { href(args?: never): string },
    ...rest: unknown[]
  ): Promise<void> {
    if (typeof to !== "string") {
      const [args, navigation] = rest as [never, NavigateOptions | undefined];
      await navigate(to.href(args), navigation);
      return;
    }
    const options = rest[0] as (NavigateOptions & RouteOptions<string>) | undefined;
    await navigate(targetHref(to, options), options);
  }

  async function navigate(href: string, navigation: NavigateOptions = {}): Promise<void> {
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
    get route() {
      const page = shown.value;
      return page && { ...page, pathname: url.value.pathname };
    },
    isCurrent: (path: string | AnyRoute, options?: RouteOptions<string> & CurrentOptions) =>
      isCurrent(url.value.pathname, path, options),
    navigate: move as Router<Route>["navigate"],
    refresh: () => go(new URL(win.location.href), undefined, false),
    back: () => win.history.back(),
    forward: () => win.history.forward(),
    dispose() {
      pending?.abort();
      win.document.removeEventListener("click", onClick);
      win.removeEventListener("popstate", onPop);
    },
  };
}
