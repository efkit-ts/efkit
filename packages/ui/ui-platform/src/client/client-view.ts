import type { UiPlan } from "../services/ui-server.js";
import type { Environment, UiClass, UiPageView, UiRouteMatch, UiView } from "../types/ui.js";
import type { Payload } from "./payload.js";
import { slotOwner } from "../lib/slot-owner.js";
import { clientSlots } from "./client-slots.js";

/** The browser's view of one route: every component reads the one client environment. */
export function clientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: Payload,
  environment: Environment,
): UiView {
  const matched = match.route.page;
  const slotted = plan.pages.get(matched)!.asSlot;
  const host = plan.hosts.get(matched);
  // A slot page declared `behind: "shown"` may render over another page than its prefix.
  const background = payload.background
    ? plan.routes.find(({ route }) => route === payload.background!.path)?.page
    : undefined;
  const layouts = plan.chains.get(background ?? matched) ?? [];
  const owner =
    (slotted !== undefined && background !== undefined
      ? slotOwner(plan.pages, plan.layouts, slotted, background, layouts)
      : undefined) ?? host?.owner;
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
          ...(background && payload.background
            ? { page: pageView(background, payload.background) }
            : {}),
          slotted: {
            name: slotted,
            page: matchedView,
            ...(owner?.kind === "layout" ? { layout: layouts.indexOf(owner.module) } : {}),
          },
        }),
  };
}
