import type { UiEnvironment, UiPlan, UiRouteMatch, UiView } from "@efkit/ui-platform";
import type { UiPayload } from "./ui-payload.js";
import { uiClientSlots } from "./ui-client-slots.js";

/** The browser's view of one route: every component reads the one client environment. */
export function uiClientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: UiPayload,
  environment: UiEnvironment,
): UiView {
  const definition = plan.pages.get(match.route.page)!;
  const hosts = [...(plan.chains.get(match.route.page) ?? []), match.route.page];
  return {
    layouts: hosts.slice(0, -1).map((layout, index) => ({
      component: plan.layouts.get(layout)!.component,
      environment,
      props: {
        data: payload.parents[index],
        parents: payload.parents.slice(0, index),
        params: payload.params,
        children: undefined,
        slots: uiClientSlots(plan, layout, index, payload, environment),
      },
    })),
    page: {
      component: definition.component,
      environment,
      props: {
        params: payload.params,
        ...(payload.search === undefined ? {} : { search: payload.search }),
        data: payload.data,
        parents: payload.parents,
        context: payload.context,
        slots: uiClientSlots(plan, match.route.page, hosts.length - 1, payload, environment),
      },
    },
  };
}
