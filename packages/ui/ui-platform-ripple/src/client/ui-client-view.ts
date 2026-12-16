import type { Environment, UiPlan, UiRouteMatch, UiView } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";
import { clientSlots } from "./ui-client-slots.js";

/** The browser's view of one route: every component reads the one client environment. */
export function clientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: Payload,
  environment: Environment,
  /** The view the browser is on: a layout the server did not load is the one it holds. */
  previous?: UiView,
): UiView {
  const definition = plan.pages.get(match.route.page)!;
  const hosts = [...(plan.chains.get(match.route.page) ?? []), match.route.page];
  const kept = new Set(payload.kept);
  // What a layout kept as it is loaded before is what the layouts and the page below it read.
  const parents = payload.parents.map((loaded, index) =>
    kept.has(index) ? previous?.layouts[index]?.props.data : loaded,
  );
  return {
    layouts: hosts.slice(0, -1).map((layout, index) => {
      const held = kept.has(index) ? previous?.layouts[index] : undefined;
      return (
        held ?? {
          component: plan.layouts.get(layout)!.component,
          environment,
          props: {
            data: parents[index],
            parents: parents.slice(0, index),
            children: undefined,
            slots: clientSlots(plan, layout, index, payload, environment),
          },
        }
      );
    }),
    page: {
      component: definition.component,
      environment,
      props: {
        params: payload.params,
        ...(payload.search === undefined ? {} : { search: payload.search }),
        data: payload.data,
        parents,
        context: payload.context,
        slots: clientSlots(plan, match.route.page, hosts.length - 1, payload, environment),
      },
    },
  };
}
