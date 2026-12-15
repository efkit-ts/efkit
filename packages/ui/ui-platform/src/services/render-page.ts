import type { DIContainer, ModuleClass, OperationScope } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type {
  UiEnvironment,
  UiPageInput,
  UiPageModule,
  UiPlatformContract,
  UiViewComponent,
} from "../types/ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";
import type { UiPlan } from "./ui-server.js";
import { createUiRoutes } from "../lib/create-ui-routes.js";
import { matchUiRoute } from "../lib/match-ui-route.js";
import { uiDocument } from "../lib/ui-document.js";
import { uiLayouts } from "../lib/ui-layouts.js";
import { uiParents } from "../lib/ui-parents.js";
import { UiPageEnvironment } from "./page-environment.js";
import { uiHost } from "./ui-host.js";
import { UiServer } from "./ui-server.js";
import { uiWork } from "./ui-work.js";

interface UiModuleView {
  container(module: object): DIContainer;
}

interface Resolved {
  readonly module: ModuleClass;
  readonly instance: object;
  readonly view: DIContainer;
}

/**
 * Resolves a nesting chain from the page out, outermost first: each module imports only the one
 * it nests inside, so each is resolved from the view of the one inside it.
 */
function* resolveChain(
  chain: readonly ModuleClass[],
  start: DIContainer,
  views: ReadonlyMap<ModuleClass, UiModuleView>,
): Generator<Effect.Effect<unknown, unknown, unknown>, Resolved[]> {
  const resolved: Resolved[] = [];
  let view = start;
  for (const module of chain.toReversed()) {
    const instance = (yield* view.resolve(module)) as object;
    view = views.get(module)!.container(instance);
    resolved.unshift({ module, instance, view });
  }
  return resolved;
}

/** Builds the serving side: the page pipeline, each `load()` reading through its module's view. */
export function createUiServer(
  plan: UiPlan,
  container: DIContainer,
  renderer: UiPlatformContract,
  operations: OperationScope,
): UiServer["Service"] {
  const routes = createUiRoutes(plan.routes);
  const page = (context: HttpEventContext, route: UiRouteHandler) =>
    Effect.gen(function* () {
      const instance = route.page();
      const module = instance.constructor as ModuleClass;
      const definition = plan.pages.get(module);
      if (!definition) {
        throw new Error(`${module.name} is not a mounted page`);
      }
      const projected = yield* Effect.context<never>();
      const environment = (owner: ModuleClass, view: DIContainer): UiEnvironment =>
        UiPageEnvironment.server({ context: projected, container: view }, operations, owner.name);
      // A `load()` reads through its page's own view, as the page reads its services.
      const load = (page: UiPageModule, input: UiPageInput) =>
        Effect.scoped(
          uiWork<unknown>(
            () => page.load!(input),
            uiHost(plan.pages.get(page.constructor as ModuleClass)!.container(page), "load"),
          ),
        );
      const params = (yield* HttpRouter.params) as Record<string, string>;
      const request = yield* HttpServerRequest.toWeb(context.request);
      const parents: unknown[] = [];
      const input = (): UiPageInput => ({
        path: definition.route,
        params,
        request,
        parents: Object.freeze([...parents]),
      });
      const view = definition.container(instance);
      const chain = yield* resolveChain(uiParents(module, plan.pages), view, plan.pages);
      for (const parent of chain) {
        const page = parent.instance as UiPageModule;
        if (page.load) {
          parents.push(yield* load(page, input()));
        }
      }
      const final = input();
      const data = instance.load ? yield* load(instance, final) : undefined;
      const shells = yield* resolveChain(
        uiLayouts(definition.layout, plan.layouts),
        view,
        plan.layouts,
      );
      const layouts: UiViewComponent[] = shells.map(({ module, view }) => ({
        component: plan.layouts.get(module)!.component,
        environment: environment(module, view),
      }));
      const document = yield* Effect.tryPromise({
        try: (signal) =>
          renderer.render(
            {
              layouts,
              page: {
                component: definition.component,
                environment: environment(module, view),
                props: { params, data, parents: final.parents },
              },
            },
            signal,
          ),
        catch: (cause) => cause,
      });
      return HttpServerResponse.html(
        uiDocument(document, { path: final.path, params, data, parents: final.parents }),
      );
    });
  const scope = (pathname: string) =>
    Effect.gen(function* () {
      const match = matchUiRoute(routes, pathname);
      const definition = match && plan.pages.get(match.route.page);
      if (!match || !definition) {
        return undefined;
      }
      const projected = yield* Effect.context<never>();
      const subject = (yield* container.resolve(match.route.page)) as object;
      return UiPageEnvironment.server(
        { context: projected, container: definition.container(subject) },
        operations,
        match.route.page.name,
      );
    });
  return UiServer.of({ page, scope });
}
