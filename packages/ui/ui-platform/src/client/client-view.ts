import type { UiPlan } from "../services/ui-server.js";
import type { UiClass } from "../types/ui.js";
import type { Environment, UiPageView, UiRouteMatch, UiView } from "../types/ui.js";
import type { Payload } from "./payload.js";
import { clientSlots } from "./client-slots.js";

/** The browser's view of one route: every component reads the one client environment. */
export function clientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: Payload,
  environment: Environment,
): UiView {
  const matched = match.route.page;
  const layouts = plan.chains.get(matched) ?? [];
  const slotted = plan.pages.get(matched)!.asSlot;
  const host = plan.hosts.get(matched);
  const parents = payload.parents;
  const pageView = (
    module: UiClass,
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
      slots: clientSlots(plan, module, level.params, payload, environment),
    },
  });
  const matchedView = pageView(matched, payload);
  return {
    layouts: layouts.map((layout, index) => ({
      component: plan.layouts.get(layout)!.component,
      environment,
      props: {
        data: parents[index],
        parents: parents.slice(0, index),
        children: undefined,
        slots: clientSlots(plan, layout, {}, payload, environment),
      },
    })),
    ...(slotted === undefined || host === undefined
      ? { page: matchedView }
      : {
          ...(host.background && payload.background
            ? { page: pageView(host.background, payload.background) }
            : {}),
          slotted: {
            name: slotted,
            page: matchedView,
            ...(host.owner.kind === "layout" ? { layout: layouts.indexOf(host.owner.module) } : {}),
          },
        }),
  };
}
