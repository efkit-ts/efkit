import type { DIContainer, ModuleClass, OperationScope } from "@efkit/core/contracts";
import type { EventBus } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { EventModule } from "@efkit/events";
import { Cause, Effect, Option } from "effect";
import { HttpRouter, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import type {
  Environment,
  LayoutInput,
  PageContext,
  PageInput,
  SlotInput,
  UiClass,
  UiPlatformContract,
  UiPageView,
  UiSlotView,
  UiView,
} from "../types/ui.js";
import type { CompiledLayout, CompiledPage, CompiledSlot, CompiledUi } from "./compile-ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";
import type { UiPlan } from "./ui-server.js";
import { acceptsHtml } from "../lib/accepts-html.js";
import { behindHeader } from "../lib/behind-header.js";
import { errorMatches } from "../lib/error-matches.js";
import { errorRank } from "../lib/error-rank.js";
import { failureStatus } from "../lib/failure-status.js";
import { fillPath } from "../lib/fill-path.js";
import { hashOf } from "../lib/hash-of.js";
import { isRenderCancelled } from "../lib/is-render-cancelled.js";
import { matchRoute } from "../lib/match-ui-route.js";
import { pageHead } from "../lib/page-head.js";
import { planId } from "../lib/plan-id.js";
import { readHave } from "../lib/read-have.js";
import { reuseHeader } from "../lib/reuse-header.js";
import { slotOwner } from "../lib/slot-owner.js";
import { streamPage } from "../lib/stream-page.js";
import { trackReads } from "../lib/track-reads.js";
import { actionsPath } from "../lib/ui-actions-path.js";
import { layoutChains } from "../lib/ui-chains.js";
import { uiDocument } from "../lib/ui-document.js";
import { createRoutes } from "../router/create-ui-routes.js";
import { levelKey } from "../router/level-key.js";
import { ownParams } from "../router/own-params.js";
import { compileUi } from "./compile-ui.js";
import { decodeRoute } from "./decode-route.js";
import { PageEnvironment } from "./page-environment.js";
import { metadataTokens } from "./ui-metadata.js";
import { UiServer } from "./ui-server.js";

/** Whether a page, layout or slot handler loads anything: it has a `handle()`. */
const loads = (handler: UiClass) => typeof handler.prototype.handle === "function";

const emptySet: ReadonlySet<string> = new Set();
const emptySlots: Readonly<Record<string, UiSlotView>> = Object.freeze({});
const emptyQuery: Readonly<Record<string, string>> = Object.freeze({});
const emptyRecord: Record<string, unknown> = {};
const emptyParents: readonly unknown[] = Object.freeze([]);
const readNames = ["request", "event"] as const;

/** What a render is told about the route it serves. */
interface RenderRoute {
  /** The page's params: strings, or what its Schemas decode. */
  readonly params: Readonly<Record<string, string>>;
  /** The params as the router read them from the address, for the page behind a slot page. */
  readonly raw: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, unknown>> | undefined;
  readonly status?: number | undefined;
  readonly declaredIndex?: number | undefined;
  /** The browser asks for the payload alone, as `payloadPath` serves it. */
  readonly payload?: boolean | undefined;
  /** The request URL, already parsed when the caller has it. */
  readonly url?: URL | undefined;
  /** The page the browser shows, when the slot page renders over it instead of its prefix page. */
  readonly behind?:
    | { readonly raw: Readonly<Record<string, string>>; readonly url: URL }
    | undefined;
}

/** One page rendered: what it reads of the route, and whether the browser holds its data. */
interface PageLevel {
  readonly level: CompiledPage;
  readonly params: Readonly<Record<string, string>>;
  readonly search: Readonly<Record<string, unknown>> | undefined;
  readonly key: string;
  readonly reused: boolean;
}

const pageLevel = (
  level: CompiledPage,
  params: Readonly<Record<string, string>>,
  search: Readonly<Record<string, unknown>> | undefined,
  queryString: string,
  held: ReadonlySet<string>,
): PageLevel => {
  const key = levelKey(level.definition.path, params, queryString);
  return { level, params, search, key, reused: held.has(key) };
};

/**
 * The serving side, over the plan compiled at startup: a request reads its page's entry, runs
 * each `handle()` as an event of its module, renders, and writes the document.
 */
export function createUiServer(
  plan: UiPlan,
  views: ReadonlyMap<ModuleClass, DIContainer>,
  bus: EventBus,
  renderer: UiPlatformContract,
  operations: OperationScope,
): UiServer["Service"] {
  const routes = createRoutes(plan.routes);
  const identity = planId(plan);
  const viewOf = (owner: ModuleClass) => {
    const view = views.get(owner);
    if (!view) {
      throw new Error(`${owner.name} has no UI view`);
    }
    return view;
  };
  const compiledUi: CompiledUi = compileUi(plan, viewOf);
  // A slot page declared `behind: "shown"`, compiled once over each page the browser opened it over.
  const overPages = new Map<CompiledPage, Map<CompiledPage, CompiledPage | null>>();
  /** The slot page over the page the browser shows, when it is declared so and something there renders its slot. */
  const overShown = (found: CompiledPage, request: Request) => {
    const name = found.definition.asSlot;
    const address = request.headers.get(behindHeader);
    if (found.definition.behind !== "shown" || name === undefined || !address) {
      return undefined;
    }
    const at = URL.parse(address, request.url);
    const match =
      at && at.origin === new URL(request.url).origin ? matchRoute(routes, at.pathname) : undefined;
    const behind = match && compiledUi.pages.get(match.route.page);
    if (!at || !match || !behind || behind.definition.asSlot !== undefined) {
      return undefined;
    }
    let over = overPages.get(found);
    if (!over) {
      overPages.set(found, (over = new Map()));
    }
    let page = over.get(behind);
    if (page === undefined) {
      const chain = plan.chains.get(behind.module) ?? [];
      const owner = slotOwner(plan.pages, plan.layouts, name, behind.module, chain);
      page = owner
        ? {
            module: found.module,
            definition: found.definition,
            view: found.view,
            slots: found.slots,
            layouts: behind.layouts,
            background: behind,
            ...(owner.kind === "layout"
              ? { ownerLayout: compiledUi.layouts.get(owner.module)! }
              : {}),
          }
        : null;
      over.set(behind, page);
    }
    return page ? { page, behind: { raw: match.params, url: at } } : undefined;
  };
  const dispatches = new Map<UiClass, ReturnType<EventBus["prepareContextDispatch"]>>();
  /** Runs one `handle()` as an event of its own module: its middleware, its scope, its services. */
  const loadOf = (handler: UiClass, input: unknown): Effect.Effect<unknown, unknown, unknown> => {
    let dispatch = dispatches.get(handler);
    if (dispatch === undefined) {
      const event = EventModule.getEvent(handler, plan.metadata) ?? handler;
      dispatch = bus.prepareContextDispatch(event, undefined, "owned");
      dispatches.set(handler, dispatch);
    }
    return dispatch(
      (store) =>
        ({
          handler,
          input,
          payload: undefined,
          store,
          result: undefined,
        }) as never,
    ) as Effect.Effect<unknown, unknown, unknown>;
  };
  /**
   * Renders one compiled page, with the layouts above it and the page behind it when it is a slot page: each
   * `handle()`, the slots, the view, the document. `status` is the response's.
   */
  const renderUncancelled = (
    context: HttpEventContext,
    request: Request,
    compiled: CompiledPage,
    route: RenderRoute,
  ) =>
    Effect.gen(function* () {
      const { params, status, declaredIndex, search } = route;
      const payloadOnly = status === undefined && route.payload === true;
      const projected = yield* Effect.context<never>();
      const environment = (owner: UiClass, view: DIContainer): Environment =>
        PageEnvironment.server({ context: projected, container: view }, operations, owner.name);
      const parsed = route.url ?? new URL(request.url);
      const queryString = parsed.search;
      // A browser that renders the page itself says what it holds: those loads may be skipped, and
      // data it already holds is not sent again.
      const have = payloadOnly ? readHave(request.headers.get(reuseHeader)) : undefined;
      const held = have?.skip ?? emptySet;
      const parents: unknown[] = [];
      const prefixes: (readonly unknown[])[] = [];
      // A layout is shared by every page under its path: it learns the request and what the
      // layouts above it loaded, and no page's params.
      for (const layout of compiled.layouts) {
        const prefix = parents.length === 0 ? emptyParents : Object.freeze(parents.slice());
        prefixes.push(prefix);
        parents.push(
          loads(layout.module)
            ? yield* loadOf(layout.module, {
                path: layout.definition.path,
                request,
                event: context,
                parents: prefix,
              } satisfies LayoutInput)
            : undefined,
        );
      }
      const frozenParents = parents.length === 0 ? emptyParents : Object.freeze(parents);
      // The pages the route renders: the page behind a slot page, then the slot page; else the page alone.
      // Each reads the params of its own route.
      const levels: PageLevel[] = [];
      let behindAddress = "";
      if (compiled.background) {
        const host = compiled.background;
        const own = route.behind?.raw ?? ownParams(host.definition.path, route.raw);
        const behindQuery = route.behind?.url.search ?? queryString;
        behindAddress = route.behind
          ? route.behind.url.pathname + behindQuery
          : fillPath(host.definition.path, own) + behindQuery;
        const decoded: Option.Option<{
          readonly params: Readonly<Record<string, unknown>>;
          readonly search?: Readonly<Record<string, unknown>> | undefined;
        }> = host.definition.route
          ? decodeRoute(host.definition.route, behindAddress)
          : Option.some({ params: own });
        if (Option.isNone(decoded)) {
          return yield* new HttpServerError.HttpServerError({
            reason: new HttpServerError.RouteNotFound({ request: context.request }),
          });
        }
        levels.push(
          pageLevel(
            host,
            decoded.value.params as Record<string, string>,
            decoded.value.search,
            behindQuery,
            held,
          ),
        );
      }
      levels.push(pageLevel(compiled, params, search, queryString, held));
      // A load that reads the request or the handler's context is not the same load for the next
      // request, so the browser is told not to hold what it returned.
      let volatile: Set<string> | undefined;
      const mark = (key: string) => {
        (volatile ??= new Set()).add(key);
      };
      const reading = <Input extends object>(input: Input, key: string | undefined): Input =>
        key === undefined ? input : trackReads(input, readNames, () => mark(key));
      const inputOf = ({
        level,
        params: levelParams,
        search: levelSearch,
        key,
      }: PageLevel): PageInput => {
        const input = {
          path: level.definition.path,
          params: levelParams,
          request,
          event: context,
          parents: frozenParents,
        } as PageInput & { search?: Readonly<Record<string, unknown>> | undefined };
        if (levelSearch !== undefined) {
          input.search = levelSearch;
        }
        return reading(input, key);
      };
      // Each slot loads with the params of the page that hosts it; a layout's slot has none.
      const slotInput = (params: Readonly<Record<string, string>>, key?: string): SlotInput =>
        reading({ params, request, event: context }, key);
      const hasSlots =
        compiled.layouts.some((layout) => layout.slots.length > 0) ||
        levels.some((entry) => entry.level.slots.length > 0);
      const effects: Effect.Effect<unknown, unknown, unknown>[] = [];
      const levelEffectIndex: number[] = [];
      levelEffectIndex.length = levels.length;
      for (let index = 0; index < levels.length; index += 1) {
        const entry = levels[index]!;
        if (loads(entry.level.module) && !entry.reused) {
          levelEffectIndex[index] = effects.length;
          effects.push(loadOf(entry.level.module, inputOf(entry)));
        } else {
          levelEffectIndex[index] = -1;
        }
      }
      let active:
        | {
            readonly host: CompiledPage | CompiledLayout;
            readonly params: Readonly<Record<string, string>>;
            readonly key?: string | undefined;
            readonly reused: boolean;
            readonly slot: CompiledSlot;
          }[]
        | undefined;
      const slotEffectIndex: number[] = [];
      if (hasSlots) {
        active = [];
        const addSlots = (
          host: CompiledPage | CompiledLayout,
          slotParams: Readonly<Record<string, string>>,
          key: string | undefined,
          reused: boolean,
        ) => {
          for (const slot of host.slots) {
            const activeIndex = active!.length;
            active!.push({ host, params: slotParams, key, reused, slot });
            if (loads(slot.module) && !reused) {
              slotEffectIndex[activeIndex] = effects.length;
              effects.push(loadOf(slot.module, slotInput(slotParams, key)));
            } else {
              slotEffectIndex[activeIndex] = -1;
            }
          }
        };
        for (const layout of compiled.layouts) {
          addSlots(layout, {}, undefined, false);
        }
        for (const entry of levels) {
          addSlots(entry.level, entry.params, entry.key, entry.reused);
        }
      }
      // The pages and their slots do not depend on one another, so they load together.
      let loaded: unknown[];
      if (effects.length === 0) {
        loaded = [];
      } else if (effects.length === 1) {
        loaded = [yield* effects[0]!];
      } else {
        loaded = yield* Effect.all(effects, { concurrency: "unbounded" });
      }
      const data: unknown[] = [];
      data.length = levels.length;
      for (let index = 0; index < levels.length; index += 1) {
        const effectIndex = levelEffectIndex[index]!;
        data[index] = effectIndex === -1 ? undefined : loaded[effectIndex];
      }
      let slotData: Record<string, unknown> = emptyRecord;
      let slotViews: Map<UiClass, UiSlotView> | undefined;
      // What each page or layout's own slots loaded: part of what a validator stands for.
      let levelSlots: Map<CompiledPage | CompiledLayout, Record<string, unknown>> | undefined;
      if (active !== undefined) {
        slotData = {};
        slotViews = new Map();
        levelSlots = new Map();
        for (let index = 0; index < active.length; index += 1) {
          const { host, params: slotParams, reused, slot } = active[index]!;
          const effectIndex = slotEffectIndex[index]!;
          const value = effectIndex === -1 ? undefined : loaded[effectIndex];
          if (!reused) {
            slotData[slot.definition.name] = value;
            levelSlots.set(host, { ...levelSlots.get(host), [slot.definition.name]: value });
          }
          slotViews.set(slot.module, {
            component: slot.definition.component,
            environment: environment(slot.module, slot.view),
            props: { params: slotParams, data: value as never },
          });
        }
      }
      const slotsOf = (slots: readonly CompiledSlot[]) => {
        if (slotViews === undefined) {
          return emptySlots;
        }
        const result: Record<string, UiSlotView> = {};
        for (const slot of slots) {
          result[slot.definition.name] = slotViews.get(slot.module)!;
        }
        return result;
      };
      const chosen: PageContext =
        queryString === ""
          ? { url: request.url, query: emptyQuery }
          : { url: request.url, query: Object.fromEntries(parsed.searchParams) };
      const views: UiPageView[] = levels.map((entry, index) => {
        const props = {
          params: entry.params,
          data: data[index],
          parents: frozenParents as never,
          context: chosen,
          slots: slotsOf(entry.level.slots),
        } as UiPageView["props"] & {
          search?: Readonly<Record<string, unknown>> | undefined;
          status?: number | undefined;
        };
        if (entry.search !== undefined) {
          props.search = entry.search;
        }
        if (entry.level === compiled && status !== undefined) {
          props.status = status;
        }
        return {
          component: entry.level.definition.component,
          environment: environment(entry.level.module, entry.level.view),
          props,
        };
      });
      const matched = views[views.length - 1]!;
      const slotName = compiled.definition.asSlot;
      const layoutViews = compiled.layouts.map((layout, index) => ({
        component: layout.definition.component,
        environment: environment(layout.module, layout.view),
        props: {
          data: parents[index],
          parents: prefixes[index] as never,
          children: undefined,
          slots: slotsOf(layout.slots),
        },
      }));
      const view: {
        route?: string;
        layouts: UiView["layouts"];
        page?: UiPageView;
        slotted?: NonNullable<UiView["slotted"]>;
      } = { layouts: layoutViews };
      if (declaredIndex === undefined) {
        view.route = compiled.definition.path;
      }
      if (slotName === undefined) {
        view.page = matched;
      } else {
        if (compiled.background) {
          view.page = views[0]!;
        }
        view.slotted = {
          name: slotName,
          page: matched,
          ...(compiled.ownerLayout
            ? { layout: compiled.layouts.indexOf(compiled.ownerLayout) }
            : {}),
        };
      }
      const behind = compiled.background ? levels[0] : undefined;
      // Data the browser holds under the same validator is not sent again, even when its `handle()`
      // had to run because it reads the request.
      let sent = data;
      let sentParents: unknown[] = parents;
      let sameKeys: string[] | undefined;
      let sameLayouts: string[] | undefined;
      if (payloadOnly && have !== undefined) {
        sent = [...data];
        sentParents = [...parents];
        levels.forEach((entry, index) => {
          const etag = have.etags.get(entry.key);
          if (
            !entry.reused &&
            etag !== undefined &&
            etag === hashOf([data[index], levelSlots?.get(entry.level) ?? emptyRecord])
          ) {
            (sameKeys ??= []).push(entry.key);
            sent[index] = undefined;
            entry.level.slots.forEach((slot) => delete slotData[slot.definition.name]);
          }
        });
        compiled.layouts.forEach((layout, index) => {
          const etag = have.etags.get(`layout:${layout.definition.path}`);
          if (
            etag !== undefined &&
            etag === hashOf([parents[index], levelSlots?.get(layout) ?? emptyRecord])
          ) {
            (sameLayouts ??= []).push(layout.definition.path);
            sentParents[index] = null;
            layout.slots.forEach((slot) => delete slotData[slot.definition.name]);
          }
        });
      }
      let reusedKeys: string[] | undefined;
      for (const entry of levels) {
        if (entry.reused) {
          (reusedKeys ??= []).push(entry.key);
        }
      }
      if (sameKeys !== undefined) {
        reusedKeys ??= [];
        reusedKeys.push(...sameKeys);
      }
      const payload: Record<string, unknown> = {
        plan: identity,
        path: compiled.definition.path,
        params,
      };
      if (search !== undefined) {
        payload.search = search;
      }
      payload.data = sent[sent.length - 1];
      payload.parents = sentParents;
      if (behind !== undefined) {
        const background: Record<string, unknown> = {
          path: behind.level.definition.path,
          params: behind.params,
          address: behindAddress,
        };
        if (behind.search !== undefined) {
          background.search = behind.search;
        }
        background.data = sent[0];
        payload.background = background;
      }
      if (reusedKeys !== undefined) {
        payload.reused = reusedKeys;
      }
      if (sameLayouts !== undefined) {
        payload.sameLayouts = sameLayouts;
      }
      if (volatile !== undefined && volatile.size > 0) {
        payload.volatile = [...volatile];
      }
      payload.context = chosen;
      payload.slots = slotData;
      // The browser finds the page again by its place among the declarations.
      if (declaredIndex !== undefined) {
        payload.error = { status, page: declaredIndex };
      }
      // A browser that runs the application renders the page itself: it is sent the payload alone.
      if (payloadOnly) {
        return HttpServerResponse.jsonUnsafe(payload, {
          headers: { "cache-control": "private, no-store" },
        });
      }
      const head = pageHead(compiled.definition, matched.props);
      if (renderer.stream) {
        const streamed = yield* streamPage(renderer, view, payload, head);
        return status === undefined ? streamed : HttpServerResponse.setStatus(streamed, status);
      }
      const rendered = yield* Effect.promise((signal) => renderer.render(view, signal));
      const options = {
        contentType: "text/html",
        headers: { "cache-control": "private, no-store" },
      };
      return HttpServerResponse.text(
        uiDocument(rendered, payload, renderer.lang, head),
        status === undefined ? options : { ...options, status },
      );
    });
  /** A load that calls `cancel` stops the render: 204, and the browser keeps what it shows. */
  const renderCompiled = (...args: Parameters<typeof renderUncancelled>) =>
    renderUncancelled(...args).pipe(
      Effect.catchCause((cause) =>
        isRenderCancelled(Cause.squash(cause))
          ? Effect.succeed(HttpServerResponse.empty({ status: 204 }))
          : Effect.failCause(cause),
      ),
    );
  /** A matched page, its route decoded when it was declared with an `effect/ui` Route. */
  const renderMatched = (
    context: HttpEventContext,
    request: Request,
    found: CompiledPage,
    params: Record<string, string>,
    payload: boolean,
    parsed?: URL,
    behind?: RenderRoute["behind"],
  ): Effect.Effect<HttpServerResponse.HttpServerResponse, unknown, unknown> => {
    const schemas = found.definition.route;
    if (!schemas) {
      const route: RenderRoute =
        parsed === undefined
          ? { params, raw: params, payload }
          : { params, raw: params, payload, url: parsed, behind };
      return renderCompiled(context, request, found, route);
    }
    return Effect.gen(function* () {
      // An `effect/ui` Route decodes the params and the query; what it cannot decode is a miss.
      const url = parsed ?? new URL(request.url);
      const decoded = decodeRoute(schemas, url.pathname + url.search);
      if (Option.isNone(decoded)) {
        return yield* new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request: context.request }),
        });
      }
      return yield* renderCompiled(context, request, found, {
        params: decoded.value.params as Record<string, string>,
        raw: params,
        search: decoded.value.search,
        payload,
        url,
        behind,
      });
    });
  };
  const page = (context: HttpEventContext, route: UiRouteHandler) =>
    Effect.gen(function* () {
      const handler = route.page();
      const found = compiledUi.pages.get(handler);
      if (!found) {
        throw new Error(`${handler.name} is not a mounted page`);
      }
      const params = (yield* HttpRouter.params) as Record<string, string>;
      const request = yield* HttpServerRequest.toWeb(context.request);
      return yield* renderMatched(context, request, found, params, false);
    });
  /** The payload of the page a request's address names: what the browser renders itself. */
  const serve = (context: HttpEventContext, request: Request) =>
    Effect.gen(function* () {
      const url = new URL(request.url);
      const match = matchRoute(routes, url.pathname);
      const found = match && compiledUi.pages.get(match.route.page);
      if (!match || !found) {
        return yield* new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request: context.request }),
        });
      }
      const shown = overShown(found, request);
      return yield* shown
        ? renderMatched(context, request, shown.page, match.params, true, url, shown.behind)
        : renderMatched(context, request, found, match.params, true, url);
    });
  /** The page `@ErrorPage` declares for a failure: inside the layouts above the request's path, or alone when they fail. */
  const error = (root: ModuleClass, failure: unknown) =>
    Effect.gen(function* () {
      const context = failure as { readonly cause: Cause.Cause<unknown> };
      const error = Cause.squash(context.cause);
      const all = plan.metadata.get(metadataTokens.errorPages, root) ?? [];
      const declared = all
        .filter(({ match }) => errorMatches(match, error))
        .sort((a, b) => errorRank(a.match) - errorRank(b.match))[0];
      if (!declared) {
        return undefined;
      }
      // A protocol failure carries its request; any other runs in the request's own fiber.
      const incoming =
        (HttpServerError.isHttpServerError(error)
          ? (error.reason as { readonly request?: HttpServerRequest.HttpServerRequest }).request
          : undefined) ??
        Option.getOrUndefined(yield* Effect.serviceOption(HttpServerRequest.HttpServerRequest));
      if (!incoming) {
        return undefined;
      }
      const request = yield* HttpServerRequest.toWeb(incoming);
      if (!acceptsHtml(request.headers.get("accept"))) {
        return undefined;
      }
      const { pathname } = new URL(request.url);
      if (pathname.startsWith(actionsPath)) {
        return undefined;
      }
      const status =
        declared.status ??
        (declared.match.kind === "status" ? declared.match.status : undefined) ??
        failureStatus(error) ??
        500;
      const chain = layoutChains([{ page: root as UiClass, route: pathname }], plan.layouts);
      const synthetic: CompiledPage = {
        module: root as UiClass,
        definition: {
          path: pathname,
          component: declared.component,
          owner: root,
          prefix: "/",
        },
        view: viewOf(root),
        slots: [],
        layouts: (chain.get(root as UiClass) ?? []).map((layout) =>
          compiledUi.layouts.get(layout)!,
        ),
      };
      const render = (compiled: CompiledPage) =>
        renderCompiled(failure as HttpEventContext, request, compiled, {
          params: {},
          raw: {},
          status,
          declaredIndex: all.indexOf(declared),
        });
      return yield* render(synthetic).pipe(
        // A layout that cannot load for this request must not hide the error page.
        Effect.catchCause((cause) =>
          Cause.hasInterrupts(cause)
            ? Effect.failCause(cause)
            : render({ ...synthetic, layouts: [] }),
        ),
        Effect.catchCause((cause) =>
          Cause.hasInterrupts(cause) ? Effect.failCause(cause) : Effect.succeed(undefined),
        ),
      );
    });
  const scope = (pathname: string) =>
    Effect.gen(function* () {
      const match = matchRoute(routes, pathname);
      const compiled = match && compiledUi.pages.get(match.route.page);
      if (!match || !compiled) {
        return undefined;
      }
      const projected = yield* Effect.context<never>();
      return PageEnvironment.server(
        { context: projected, container: compiled.view },
        operations,
        compiled.module.name,
      );
    });
  return UiServer.of({ page, serve, scope, error });
}
