import type { DIContainer, ModuleClass, OperationScope } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import { Effect } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type {
  UiEnvironment,
  UiPageInput,
  UiPlatformContract,
  UiSlotView,
  UiView,
} from "../types/ui.js";
import type { CompiledPage, CompiledSlot } from "./compile-ui.js";
import type { UiRouteHandler } from "./ui-route-handler.js";
import type { UiPlan } from "./ui-server.js";
import { createUiRoutes } from "../lib/create-ui-routes.js";
import { matchUiRoute } from "../lib/match-ui-route.js";
import { uiDocument } from "../lib/ui-document.js";
import { compileUi } from "./compile-ui.js";
import { UiPageEnvironment } from "./page-environment.js";
import { uiHost } from "./ui-host.js";
import { uiPageContext } from "./ui-page-context.js";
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
  const routes = createUiRoutes(plan.routes);
  // Module instances exist only after init, so the plan is compiled by the first request, once.
  let compiled: ReadonlyMap<ModuleClass, CompiledPage> | undefined;
  const pages = () =>
    Effect.suspend(() =>
      compiled
        ? Effect.succeed(compiled)
        : Effect.map(compileUi(plan, container), (result) => (compiled = result)),
    );
  const page = (context: HttpEventContext, route: UiRouteHandler) =>
    Effect.gen(function* () {
      const instance = route.page();
      const compiled = (yield* pages()).get(instance.constructor as ModuleClass);
      if (!compiled) {
        throw new Error(`${instance.constructor.name} is not a mounted page`);
      }
      const projected = yield* Effect.context<never>();
      const environment = (owner: ModuleClass, view: DIContainer): UiEnvironment =>
        UiPageEnvironment.server({ context: projected, container: view }, operations, owner.name);
      const params = (yield* HttpRouter.params) as Record<string, string>;
      const request = yield* HttpServerRequest.toWeb(context.request);
      const input = (): UiPageInput => ({
        path: compiled.definition.path,
        params,
        request,
        event: context,
        parents: Object.freeze([...parents]),
      });
      const parents: unknown[] = [];
      for (const layout of compiled.layouts) {
        parents.push(
          layout.instance.load
            ? yield* loadOf(layout.instance, layout.view, input(), `${layout.module.name}.load`)
            : undefined,
        );
      }
      const final = input();
      const data = compiled.instance.load
        ? yield* loadOf(compiled.instance, compiled.view, final, `${compiled.module.name}.load`)
        : undefined;
      const hosts = [...compiled.layouts, compiled];
      const slotViews = new Map<ModuleClass, UiSlotView>();
      const slotData: Record<string, unknown> = {};
      for (const host of hosts) {
        for (const slot of host.slots) {
          const data = slot.instance.load
            ? yield* loadOf(
                slot.instance,
                slot.view,
                { params, request, event: context },
                `${slot.module.name}.load`,
              )
            : undefined;
          slotData[slot.definition.name] = data;
          slotViews.set(slot.module, {
            component: slot.definition.component,
            environment: environment(slot.module, slot.view),
            props: { params, data: data as never },
          });
        }
      }
      const slotsOf = (slots: readonly CompiledSlot[]) =>
        Object.fromEntries(
          slots.map((slot) => [slot.definition.name, slotViews.get(slot.module)!]),
        );
      const chosen = uiPageContext(request.url);
      const view: UiView = {
        layouts: compiled.layouts.map((layout, index) => ({
          component: layout.definition.component,
          environment: environment(layout.module, layout.view),
          props: {
            data: parents[index],
            parents: Object.freeze(parents.slice(0, index)) as never,
            params,
            children: undefined,
            slots: slotsOf(layout.slots),
          },
        })),
        page: {
          component: compiled.definition.component,
          environment: environment(compiled.module, compiled.view),
          props: {
            params,
            data,
            parents: Object.freeze([...parents]) as never,
            context: chosen,
            slots: slotsOf(compiled.slots),
          },
        },
      };
      const document = yield* Effect.tryPromise({
        try: (signal) => renderer.render(view, signal),
        catch: (cause) => cause,
      });
      return HttpServerResponse.html(
        uiDocument(document, {
          path: compiled.definition.path,
          params,
          data,
          parents,
          context: chosen,
          slots: slotData,
        }),
      );
    });
  const scope = (pathname: string) =>
    Effect.gen(function* () {
      const match = matchUiRoute(routes, pathname);
      const compiled = match && (yield* pages()).get(match.route.page);
      if (!match || !compiled) {
        return undefined;
      }
      const projected = yield* Effect.context<never>();
      return UiPageEnvironment.server(
        { context: projected, container: compiled.view },
        operations,
        compiled.module.name,
      );
    });
  return UiServer.of({ page, scope });
}
