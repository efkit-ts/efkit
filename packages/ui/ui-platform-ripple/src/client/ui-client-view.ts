import type { UiEnvironment, UiPlan, UiRouteMatch, UiView } from "@efkit/ui-platform";
import { uiLayouts } from "@efkit/ui-platform";
import type { UiPayload } from "./ui-payload.js";

/** The browser's view of one route: every component reads the one client environment. */
export function uiClientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: UiPayload,
  environment: UiEnvironment,
): UiView {
  const definition = plan.pages.get(match.route.page)!;
  return {
    layouts: uiLayouts(definition.layout, plan.layouts).map((layout) => ({
      component: plan.layouts.get(layout)!.component,
      environment,
    })),
    page: {
      component: definition.component,
      environment,
      props: { params: payload.params, data: payload.data, parents: payload.parents },
    },
  };
}
