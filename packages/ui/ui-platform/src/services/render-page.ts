import type { DIContainer, ModuleClass, OperationScope } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import { Cause, Effect, Option } from "effect";
import { HttpRouter, HttpServerError, HttpServerRequest, HttpServerResponse } from "effect/http";
import type {
  Environment,
  LayoutInput,
  PageInput,
  SlotInput,
  UiPlatformContract,
  UiPageView,
  UiSlotView,
  UiView,
} from "../types/ui.js";
import type { CompiledLayout, CompiledPage, CompiledSlot, CompiledUi } from "./compile-ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";
import type { UiPlan } from "./ui-server.js";
import { acceptsHtml } from "../lib/accepts-html.js";
import { createRoutes } from "../lib/create-ui-routes.js";
import { errorMatches } from "../lib/error-matches.js";
import { errorRank } from "../lib/error-rank.js";
import { failureStatus } from "../lib/failure-status.js";
import { fillPath } from "../lib/fill-path.js";
import { levelKey } from "../lib/level-key.js";
import { matchRoute } from "../lib/match-ui-route.js";
import { navigationHeader } from "../lib/navigation-header.js";
import { ownParams } from "../lib/own-params.js";
import { payloadNavigation } from "../lib/payload-navigation.js";
import { readReuseKeys } from "../lib/read-reuse-keys.js";
import { reuseHeader } from "../lib/reuse-header.js";
import { streamPage } from "../lib/stream-page.js";
import { trackReads } from "../lib/track-reads.js";
import { actionsPath } from "../lib/ui-actions-path.js";
import { layoutChains } from "../lib/ui-chains.js";
import { uiDocument } from "../lib/ui-document.js";
import { compileUi } from "./compile-ui.js";
import { decodeRoute } from "./decode-route.js";
import { PageEnvironment } from "./page-environment.js";
import { uiHost } from "./ui-host.js";
import { metadataTokens } from "./ui-metadata.js";
import { pageContext } from "./ui-page-context.js";
import { UiServer } from "./ui-server.js";
import { uiWork } from "./ui-work.js";

/** Runs one `load()` through its module's own view, as the module reads its services. */
const loadOf = (
  instance: { load?(input: never): unknown },
  view: DIContainer,
  input: unknown,
  subject: string,
): Effect.Effect<unknown, unknown, unknown> =>
  Effect.scoped(
    uiWork<unknown>(
      () => (instance.load as ((input: unknown) => unknown) | undefined)!(input),
      uiHost(view, subject),
    ),
  );

/** What a render is told about the route it serves. */
interface RenderRoute {
  /** The page's params: strings, or what its Schemas decode. */
  readonly params: Readonly<Record<string, string>>;
  /** The params as the router read them from the address, for the host of a slot page. */
  readonly raw: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, unknown>> | undefined;
  readonly status?: number | undefined;
  readonly declaredIndex?: number | undefined;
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
 * each `load()` through its module's view, renders, and writes the document.
 */
export function createUiServer(
  plan: UiPlan,
  container: DIContainer,
  renderer: UiPlatformContract,
  operations: OperationScope,
): UiServer["Service"] {
  const routes = createRoutes(plan.routes);
  // Module instances exist only after init, so the plan is compiled by the first request, once.
  let compiled: CompiledUi | undefined;
  const pages = () =>
    Effect.suspend(() =>
      compiled
        ? Effect.succeed(compiled)
        : Effect.map(compileUi(plan, container), (result) => (compiled = result)),
    );
  /**
   * Renders one compiled page, with the layouts above it and its host when it is a slot page: each
   * `load()`, the slots, the view, the document. `status` is the response's.
   */
  const renderCompiled = (
    context: HttpEventContext,
    request: Request,
    compiled: CompiledPage,
    route: RenderRoute,
  ) =>
    Effect.gen(function* () {
      const { params, status, declaredIndex, search } = route;
      const projected = yield* Effect.context<never>();
      const environment = (owner: ModuleClass, view: DIContainer): Environment =>
        PageEnvironment.server({ context: projected, container: view }, operations, owner.name);
      const queryString = new URL(request.url).search;
      // A browser that renders the page itself names the pages it holds, whose loads are skipped.
      const payloadOnly =
        status === undefined && request.headers.get(navigationHeader) === payloadNavigation;
      const held = payloadOnly
        ? readReuseKeys(request.headers.get(reuseHeader))
        : new Set<string>();
      const parents: unknown[] = [];
      // A layout is shared by every page under its path: it learns the request and what the
      // layouts above it loaded, and no page's params.
      for (const layout of compiled.layouts) {
        parents.push(
          layout.instance.load
            ? yield* loadOf(
                layout.instance,
                layout.view,
                {
                  path: layout.definition.path,
                  request,
                  event: context,
                  parents: Object.freeze([...parents]),
                } satisfies LayoutInput,
                `${layout.module.name}.load`,
              )
            : undefined,
        );
      }
      // The pages the route renders: a slot page's host, then the slot page; else the page alone.
      // Each reads the params of its own route.
      const levels: PageLevel[] = [];
      if (compiled.host?.kind === "page") {
        const host = compiled.host.page;
        const own = ownParams(host.definition.path, route.raw);
        const decoded: Option.Option<{
          readonly params: Readonly<Record<string, unknown>>;
          readonly search?: Readonly<Record<string, unknown>> | undefined;
        }> = host.definition.route
          ? decodeRoute(host.definition.route, fillPath(host.definition.path, own) + queryString)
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
            queryString,
            held,
          ),
        );
      }
      levels.push(pageLevel(compiled, params, search, queryString, held));
      // A load that reads the request or the handler's context is not the same load for the next
      // request, so the browser is told not to hold what it returned.
      const volatile = new Set<string>();
      const reading = <Input extends object>(input: Input, key: string | undefined): Input =>
        key === undefined
          ? input
          : trackReads(input, ["request", "event"], () => volatile.add(key));
      const inputOf = ({ level, params, search, key }: PageLevel): PageInput =>
        reading(
          {
            path: level.definition.path,
            params,
            ...(search === undefined ? {} : { search }),
            request,
            event: context,
            parents: Object.freeze([...parents]),
          },
          key,
        );
      // Each slot loads with the params of the page that hosts it; a layout's slot has none.
      const slotInput = (params: Readonly<Record<string, string>>, key?: string): SlotInput =>
        reading({ params, request, event: context }, key);
      const hosts: {
        readonly host: CompiledPage | CompiledLayout;
        readonly params: Readonly<Record<string, string>>;
        readonly key?: string;
        readonly reused: boolean;
      }[] = [
        ...compiled.layouts.map((host) => ({ host, params: {}, reused: false })),
        ...levels.map(({ level, params, key, reused }) => ({ host: level, params, key, reused })),
      ];
      const active = hosts.flatMap((owner) => owner.host.slots.map((slot) => ({ ...owner, slot })));
      // The pages and their slots do not depend on one another, so they load together.
      const loaded = yield* Effect.all(
        [
          ...levels.map((entry) =>
            entry.level.instance.load && !entry.reused
              ? loadOf(
                  entry.level.instance,
                  entry.level.view,
                  inputOf(entry),
                  `${entry.level.module.name}.load`,
                )
              : Effect.succeed(undefined),
          ),
          ...active.map(({ params, key, reused, slot }) =>
            slot.instance.load && !reused
              ? loadOf(slot.instance, slot.view, slotInput(params, key), `${slot.module.name}.load`)
              : Effect.succeed(undefined),
          ),
        ],
        { concurrency: "unbounded" },
      );
      const data = loaded.slice(0, levels.length);
      const slotData: Record<string, unknown> = {};
      const slotViews = new Map<ModuleClass, UiSlotView>();
      active.forEach(({ params, reused, slot }, index) => {
        const value = loaded[levels.length + index];
        if (!reused) {
          slotData[slot.definition.name] = value;
        }
        slotViews.set(slot.module, {
          component: slot.definition.component,
          environment: environment(slot.module, slot.view),
          props: { params, data: value as never },
        });
      });
      const slotsOf = (slots: readonly CompiledSlot[]) =>
        Object.fromEntries(
          slots.map((slot) => [slot.definition.name, slotViews.get(slot.module)!]),
        );
      const chosen = pageContext(request.url);
      const viewOf = ({ level, params, search }: PageLevel, index: number): UiPageView => ({
        component: level.definition.component,
        environment: environment(level.module, level.view),
        props: {
          params,
          ...(search === undefined ? {} : { search }),
          data: data[index],
          parents: Object.freeze([...parents]) as never,
          context: chosen,
          slots: slotsOf(level.slots),
          ...(level === compiled && status !== undefined ? { status } : {}),
        },
      });
      const views = levels.map(viewOf);
      const matched = views.at(-1)!;
      const slot = compiled.definition.slot;
      const view: UiView = {
        ...(declaredIndex === undefined ? { route: compiled.definition.path } : {}),
        layouts: compiled.layouts.map((layout, index) => ({
          component: layout.definition.component,
          environment: environment(layout.module, layout.view),
          props: {
            data: parents[index],
            parents: Object.freeze(parents.slice(0, index)) as never,
            children: undefined,
            slots: slotsOf(layout.slots),
          },
        })),
        ...(slot !== undefined && compiled.host?.kind === "layout"
          ? { slotted: { name: slot, page: matched, layout: compiled.layouts.length - 1 } }
          : slot !== undefined && compiled.host
            ? { page: views[0]!, slotted: { name: slot, page: matched } }
            : { page: matched }),
      };
      const [host] = compiled.host?.kind === "page" ? levels : [];
      const payload = {
        path: compiled.definition.path,
        params,
        ...(search === undefined ? {} : { search }),
        data: data.at(-1),
        parents,
        ...(host === undefined
          ? {}
          : {
              host: {
                path: host.level.definition.path,
                params: host.params,
                ...(host.search === undefined ? {} : { search: host.search }),
                data: data[0],
              },
            }),
        ...(levels.some((entry) => entry.reused)
          ? { reused: levels.filter((entry) => entry.reused).map((entry) => entry.key) }
          : {}),
        ...(volatile.size === 0 ? {} : { volatile: [...volatile] }),
        context: chosen,
        slots: slotData,
        // The browser's classes may be renamed by its minifier, so it takes each host's slot
        // names from here, in the order the host declared them.
        slotNames: hosts.map(({ host }) => host.slots.map((slot) => slot.definition.name)),
        // The browser finds the page again by its place among the declarations.
        ...(declaredIndex === undefined ? {} : { error: { status, page: declaredIndex } }),
      };
      // A browser that runs the application renders the page itself: it is sent the payload alone.
      if (payloadOnly) {
        return HttpServerResponse.setHeader(
          HttpServerResponse.jsonUnsafe(payload),
          "vary",
          `${navigationHeader}, ${reuseHeader}`,
        );
      }
      const response = renderer.stream
        ? yield* streamPage(renderer, view, payload)
        : HttpServerResponse.html(
            uiDocument(
              yield* Effect.tryPromise({
                try: (signal) => renderer.render(view, signal),
                catch: (cause) => cause,
              }),
              payload,
            ),
          );
      const varied = HttpServerResponse.setHeader(response, "vary", navigationHeader);
      return status === undefined ? varied : HttpServerResponse.setStatus(varied, status);
    });
  const page = (context: HttpEventContext, route: UiRouteHandler) =>
    Effect.gen(function* () {
      const instance = route.page();
      const found = (yield* pages()).pages.get(instance.constructor as ModuleClass);
      if (!found) {
        throw new Error(`${instance.constructor.name} is not a mounted page`);
      }
      const params = (yield* HttpRouter.params) as Record<string, string>;
      const request = yield* HttpServerRequest.toWeb(context.request);
      const schemas = found.definition.route;
      if (!schemas) {
        return yield* renderCompiled(context, request, found, { params, raw: params });
      }
      // An `effect/ui` Route decodes the params and the query; what it cannot decode is a miss.
      const { pathname, search } = new URL(request.url);
      const decoded = decodeRoute(schemas, pathname + search);
      if (Option.isNone(decoded)) {
        return yield* new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request: context.request }),
        });
      }
      return yield* renderCompiled(context, request, found, {
        params: decoded.value.params as Record<string, string>,
        raw: params,
        search: decoded.value.search,
      });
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
      const compiledUi = yield* pages();
      const chain = layoutChains([{ page: root, route: pathname }], plan.layouts);
      const synthetic: CompiledPage = {
        module: root,
        definition: { path: pathname, component: declared.component, container: () => container },
        instance: {},
        view: container,
        slots: [],
        layouts: (chain.get(root) ?? []).map((layout) => compiledUi.layouts.get(layout)!),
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
        Effect.catch(() => render({ ...synthetic, layouts: [] })),
        Effect.catch(() => Effect.succeed(undefined)),
      );
    });
  const scope = (pathname: string) =>
    Effect.gen(function* () {
      const match = matchRoute(routes, pathname);
      const compiled = match && (yield* pages()).pages.get(match.route.page);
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
  return UiServer.of({ page, scope, error });
}
