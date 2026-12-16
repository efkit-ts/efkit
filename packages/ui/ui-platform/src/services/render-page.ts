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
import { heldHeader } from "../lib/held-header.js";
import { matchRoute } from "../lib/match-ui-route.js";
import { navigationHeader } from "../lib/navigation-header.js";
import { payloadNavigation } from "../lib/payload-navigation.js";
import { streamPage } from "../lib/stream-page.js";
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
   * Renders one compiled page, with the layouts above it: each `load()`, the slots, the view,
   * the document. `status` is the response's.
   */
  const renderCompiled = (
    context: HttpEventContext,
    request: Request,
    compiled: CompiledPage,
    params: Record<string, string>,
    status?: number,
    declaredIndex?: number,
    search?: Readonly<Record<string, unknown>>,
  ) =>
    Effect.gen(function* () {
      const projected = yield* Effect.context<never>();
      const environment = (owner: ModuleClass, view: DIContainer): Environment =>
        PageEnvironment.server({ context: projected, container: view }, operations, owner.name);
      // A browser that renders the page itself says which layouts it keeps; a layout that loads
      // once is not loaded again for it, nor are its slots.
      const held =
        request.headers.get(navigationHeader) === payloadNavigation
          ? new Set((request.headers.get(heldHeader) ?? "").split(",").filter(Boolean))
          : new Set<string>();
      const kept = compiled.layouts.flatMap((layout, index) =>
        layout.definition.reload === "once" && held.has(layout.definition.path) ? [index] : [],
      );
      const parents: unknown[] = [];
      // A layout is shared by every page under its path: it learns the request and what the
      // layouts above it loaded, and no page's params.
      for (const [index, layout] of compiled.layouts.entries()) {
        parents.push(
          layout.instance.load && !kept.includes(index)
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
      const final: PageInput = {
        path: compiled.definition.path,
        params,
        ...(search === undefined ? {} : { search }),
        request,
        event: context,
        parents: Object.freeze([...parents]),
      };
      // The slots that are active for this request, each with the params of the page that hosts it.
      const slotInput = (host: CompiledPage | CompiledLayout): SlotInput => ({
        params: host === compiled ? params : {},
        request,
        event: context,
      });
      const active = [...compiled.layouts, compiled].flatMap((host, index) =>
        (kept.includes(index) ? [] : host.slots)
          .filter((slot) => slot.definition.when?.(slotInput(host)) !== false)
          .map((slot) => ({ host, slot })),
      );
      // The page and its slots do not depend on one another, so they load together.
      const [data, ...loaded] = yield* Effect.all(
        [
          compiled.instance.load
            ? loadOf(compiled.instance, compiled.view, final, `${compiled.module.name}.load`)
            : Effect.succeed(undefined),
          ...active.map(({ host, slot }) =>
            slot.instance.load
              ? loadOf(slot.instance, slot.view, slotInput(host), `${slot.module.name}.load`)
              : Effect.succeed(undefined),
          ),
        ],
        { concurrency: "unbounded" },
      );
      const slotViews = new Map<ModuleClass, UiSlotView>();
      const slotData: Record<string, unknown> = {};
      active.forEach(({ host, slot }, index) => {
        slotData[slot.definition.name] = loaded[index];
        slotViews.set(slot.module, {
          component: slot.definition.component,
          environment: environment(slot.module, slot.view),
          props: { params: slotInput(host).params, data: loaded[index] as never },
        });
      });
      // The names of the slots the host does not give, so the browser does not make them either.
      const inactive = [...compiled.layouts, compiled].map((host, index) =>
        kept.includes(index)
          ? []
          : host.slots
              .filter((slot) => !slotViews.has(slot.module))
              .map((slot) => slot.definition.name),
      );
      const slotsOf = (slots: readonly CompiledSlot[]) =>
        Object.fromEntries(
          slots
            .filter((slot) => slotViews.has(slot.module))
            .map((slot) => [slot.definition.name, slotViews.get(slot.module)!]),
        );
      const chosen = pageContext(request.url);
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
        page: {
          component: compiled.definition.component,
          environment: environment(compiled.module, compiled.view),
          props: {
            params,
            ...(search === undefined ? {} : { search }),
            data,
            parents: Object.freeze([...parents]) as never,
            context: chosen,
            slots: slotsOf(compiled.slots),
            ...(status === undefined ? {} : { status }),
          },
        },
      };
      const payload = {
        path: compiled.definition.path,
        params,
        ...(search === undefined ? {} : { search }),
        data,
        parents,
        context: chosen,
        slots: slotData,
        // The browser's classes may be renamed by its minifier, so it takes each host's slot
        // names from here, in the order the host declared them.
        slotNames: [...compiled.layouts, compiled].map((host) =>
          host.slots.map((slot) => slot.definition.name),
        ),
        ...(inactive.some((names) => names.length > 0) ? { inactive } : {}),
        // The layouts the browser keeps as they are: not loaded, so there is nothing of theirs here.
        ...(kept.length > 0 ? { kept } : {}),
        // The browser finds the page again by its place among the declarations.
        ...(declaredIndex === undefined ? {} : { error: { status, page: declaredIndex } }),
      };
      // A browser that runs the application renders the page itself: it is sent the payload alone.
      if (status === undefined && request.headers.get(navigationHeader) === payloadNavigation) {
        return HttpServerResponse.setHeader(
          HttpServerResponse.jsonUnsafe(payload),
          "vary",
          navigationHeader,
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
        return yield* renderCompiled(context, request, found, params);
      }
      // An `effect/ui` Route decodes the params and the query; what it cannot decode is a miss.
      const { pathname, search } = new URL(request.url);
      const decoded = decodeRoute(schemas, pathname + search);
      if (Option.isNone(decoded)) {
        return yield* new HttpServerError.HttpServerError({
          reason: new HttpServerError.RouteNotFound({ request: context.request }),
        });
      }
      return yield* renderCompiled(
        context,
        request,
        found,
        decoded.value.params as Record<string, string>,
        undefined,
        undefined,
        decoded.value.search,
      );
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
        renderCompiled(
          failure as HttpEventContext,
          request,
          compiled,
          {},
          status,
          all.indexOf(declared),
        );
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
