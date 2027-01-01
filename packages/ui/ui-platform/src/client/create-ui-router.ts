import type { Any as AnyRoute } from "effect/ui/Route";
import type { RouteOptions } from "../router/register.js";
import type { CurrentOptions, NavigateOptions, Route, Router } from "../router/ui-router.js";
import type { UiPlan } from "../services/ui-server.js";
import type { Environment, UiRouteMatch, UiView } from "../types/ui.js";
import { behindHeader } from "../lib/behind-header.js";
import { matchRoute } from "../lib/match-ui-route.js";
import { pageHead } from "../lib/page-head.js";
import { payloadUrl } from "../lib/payload-url.js";
import { planId } from "../lib/plan-id.js";
import { reuseHeader } from "../lib/reuse-header.js";
import { writeHave } from "../lib/write-have.js";
import { createRoutes } from "../router/create-ui-routes.js";
import { isCurrent } from "../router/is-current.js";
import { resolveHref } from "../router/resolve-href.js";
import { anchorTarget } from "./anchor-target.js";
import { applyHead } from "./apply-head.js";
import { clientView } from "./client-view.js";
import { closedPayload } from "./closed-payload.js";
import { haveOf } from "./have-of.js";
import { heldLevels } from "./held-levels.js";
import { keepsScreen } from "./keeps-screen.js";
import { linkTarget } from "./link-target.js";
import { type Payload } from "./payload.js";
import { reusedPayload } from "./reused-payload.js";

/** A value a renderer can follow: what reads `value` in a component is told when it changes. */
export interface Cell<T> {
  value: T;
}

export interface CreateUiRouterOptions {
  readonly plan: UiPlan;
  /** The renderer's route: it shows the view the router moves to. */
  readonly route: { set(view: UiView): void };
  /** Makes the cells the router keeps its address and shown route in. */
  readonly cell: <T>(initial: T) => Cell<T>;
  readonly environment: Environment;
  /** What the server rendered into the page the router starts on. */
  readonly initial: Payload;
  readonly window?: Window & typeof globalThis;
  /** Fetches another page; by default the browser's `fetch`, looked up per call. */
  readonly fetch?: typeof globalThis.fetch | undefined;
  /** Shows a page by a full load, which only the server can render; by default the window's `location.assign`. */
  readonly fullLoad?: ((target: URL) => void) | undefined;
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
  const fullLoad = options.fullLoad ?? ((target: URL) => win.location.assign(target));
  const url = options.cell(new URL(win.location.href));
  // The route of the page shown, with what it decoded; an error page has none.
  const shown = options.cell(shownOf(options.initial));
  let pending: AbortController | undefined;
  // What the browser shows, with the data of every page in it: the pages a navigation keeps are not loaded again.
  let shownPayload = options.initial;

  const identity = planId(plan);

  /** What a request for a page's payload came to. */
  type Outcome =
    | { readonly kind: "page"; readonly payload: Payload; readonly match: UiRouteMatch }
    | { readonly kind: "kept" }
    | { readonly kind: "reload" };

  /** The address of the page on screen, for a slot page at `target` that renders over it. */
  const behindOf = (target: URL) => {
    const page = matchRoute(routes, target.pathname)?.route.page;
    if (shownPayload.error || !page || plan.pages.get(page)?.behind !== "shown") {
      return undefined;
    }
    if (shownPayload.background) {
      return shownPayload.background.address;
    }
    const at = new URL(shownPayload.context.url);
    return at.pathname + at.search;
  };

  /** Asks the server for the payload of `target`, saying what the browser holds in `base`. */
  async function fetchOutcome(
    target: URL,
    signal: AbortSignal,
    base: Payload | undefined,
  ): Promise<Outcome> {
    const fetcher = options.fetch ?? globalThis.fetch;
    const held = base ? heldLevels(plan, base) : undefined;
    const behind = behindOf(target);
    const response = await fetcher(
      new URL(payloadUrl(target.pathname, target.search), win.location.href),
      {
        headers: {
          accept: "application/json",
          ...(held ? { [reuseHeader]: writeHave(haveOf(held)) } : {}),
          ...(behind ? { [behindHeader]: behind } : {}),
        },
        credentials: "same-origin",
        signal,
      },
    );
    // A load that cancelled the render leaves the browser where it is.
    if (response.status === 204) {
      return { kind: "kept" };
    }
    if (
      !response.ok ||
      !(response.headers.get("content-type") ?? "").includes("application/json")
    ) {
      return { kind: "reload" };
    }
    const sent = (await response.json()) as Payload;
    // A server of another shape (a deploy happened) is read by a full load.
    if (sent.plan !== undefined && sent.plan !== identity) {
      return { kind: "reload" };
    }
    const payload = held && base ? reusedPayload(plan, sent, held) : sent;
    const match = payload.error ? undefined : matchRoute(routes, payload.path);
    return match ? { kind: "page", payload, match } : { kind: "reload" };
  }

  /** Payloads asked for ahead of a click: used once by the navigation that follows, then gone. */
  const prefetched = new Map<
    string,
    { readonly base: Payload; readonly at: number; readonly outcome: Promise<Outcome | undefined> }
  >();
  const prefetchLifetime = 5000;

  /** A page a navigation moves to: its payload and its route. */
  interface Next {
    readonly payload: Payload;
    readonly match: UiRouteMatch;
  }

  /** Shows a page: what a navigation runs once the address has moved. */
  const show = ({ payload, match }: Next) => {
    prefetched.clear();
    shownPayload = payload;
    const view = clientView(plan, match, payload, environment);
    route.set(view);
    shown.value = shownOf(payload);
    const matched = view.slotted?.page ?? view.page;
    applyHead(win.document, matched && pageHead(plan.pages.get(match.route.page)!, matched.props));
  };

  /** Fetches the page at `target`: the page to show once the address has moved, `null` when the page is kept, or `undefined` when only a full load can show it. */
  async function load(
    target: URL,
    signal: AbortSignal,
    reuse: boolean,
  ): Promise<Next | null | undefined> {
    // Closing a slot page shows the page behind it, which the browser holds: no request.
    const closed = reuse ? closedPayload(routes, shownPayload, target) : undefined;
    const behind = closed && matchRoute(routes, closed.path);
    if (closed && behind) {
      return { payload: closed, match: behind };
    }
    const hit = prefetched.get(target.href);
    prefetched.delete(target.href);
    const ready =
      reuse && hit?.base === shownPayload && Date.now() - hit.at < prefetchLifetime
        ? await hit.outcome
        : undefined;
    const outcome = ready ?? (await fetchOutcome(target, signal, reuse ? shownPayload : undefined));
    if (outcome.kind === "kept") {
      return null;
    }
    if (outcome.kind === "reload") {
      return undefined;
    }
    return outcome;
  }

  /** Moves to `target`; `change` moves the address, told whether the page on screen stays. */
  async function go(
    target: URL,
    change: ((target: URL, keepsScroll: boolean) => void) | undefined,
    reuse = true,
  ): Promise<void> {
    pending?.abort();
    const controller = (pending = new AbortController());
    let next: Next | null | undefined;
    try {
      next = await load(target, controller.signal, reuse);
    } catch {
      next = undefined;
    }
    if (controller.signal.aborted) {
      return;
    }
    if (next === null) {
      return;
    }
    if (!next) {
      fullLoad(target);
      return;
    }
    // The address moves first: the page's components read it as the page they run in.
    change?.(target, keepsScreen(shownPayload, next.payload));
    show(next);
    url.value = target;
  }

  /** Asks for the payload of a link the pointer is over or that has focus, once per address. */
  const prefetch = (event: Event) => {
    const anchor = (event.target as Element | null)?.closest?.("a[href]");
    const target = anchor && anchorTarget(anchor, win.location);
    const saving = (win.navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (
      !target ||
      saving ||
      target.href === win.location.href ||
      prefetched.has(target.href) ||
      closedPayload(routes, shownPayload, target)
    ) {
      return;
    }
    const base = shownPayload;
    const outcome = fetchOutcome(target, new AbortController().signal, base).catch(() => {
      prefetched.delete(target.href);
      return undefined;
    });
    prefetched.set(target.href, { base, at: Date.now(), outcome });
  };
  win.document.addEventListener("pointerover", prefetch);
  win.document.addEventListener("focusin", prefetch);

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
    await navigate(resolveHref(to, options), options);
  }

  async function navigate(href: string, navigation: NavigateOptions = {}): Promise<void> {
    const target = new URL(href, win.location.href);
    if (target.origin !== win.location.origin) {
      fullLoad(target);
      return;
    }
    await go(target, (next, keepsScroll) => {
      if (navigation.replace) {
        win.history.replaceState(null, "", next);
      } else {
        win.history.pushState(null, "", next);
      }
      if (next.hash === "" && !keepsScroll) {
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
      // The fields in the order `serverRouter` writes them, so a page that prints its route
      // hydrates with the same text the server rendered.
      return (
        page && {
          path: page.path,
          pathname: url.value.pathname,
          params: page.params,
          search: page.search,
        }
      );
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
      win.document.removeEventListener("pointerover", prefetch);
      win.document.removeEventListener("focusin", prefetch);
      win.removeEventListener("popstate", onPop);
    },
  };
}
