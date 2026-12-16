import type { ModuleClass } from "@efkit/core/contracts";
import type { Environment, UiPageView, UiPlan, UiRouteMatch, UiView } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";
import { clientSlots } from "./ui-client-slots.js";

/** The browser's view of one route: every component reads the one client environment. */
export function clientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: Payload,
  environment: Environment,
): UiView {
  const matched = match.route.page;
  const layouts = plan.chains.get(matched) ?? [];
  const slotHost = plan.hosts.get(matched);
  const parents = payload.parents;
  const pageView = (
    module: ModuleClass,
    index: number,
    level: {
      readonly params: Payload["params"];
      readonly search?: Payload["search"] | undefined;
      readonly data?: unknown;
    },
  ): UiPageView => ({
    component: plan.pages.get(module)!.component,
    environment,
    props: {
      params: level.params,
      ...(level.search === undefined ? {} : { search: level.search }),
      data: level.data,
      parents,
      context: payload.context,
      slots: clientSlots(plan, module, layouts.length + index, level.params, payload, environment),
    },
  });
  const slot = plan.pages.get(matched)!.slot;
  const matchedView = pageView(matched, slotHost?.kind === "page" ? 1 : 0, payload);
  return {
    layouts: layouts.map((layout, index) => ({
      component: plan.layouts.get(layout)!.component,
      environment,
      props: {
        data: parents[index],
        parents: parents.slice(0, index),
        children: undefined,
        slots: clientSlots(plan, layout, index, {}, payload, environment),
      },
    })),
    ...(slot === undefined || slotHost === undefined
      ? { page: matchedView }
      : slotHost.kind === "layout"
        ? { slotted: { name: slot, page: matchedView, layout: layouts.length - 1 } }
        : {
            page: pageView(slotHost.module, 0, payload.host!),
            slotted: { name: slot, page: matchedView },
          }),
  };
}
