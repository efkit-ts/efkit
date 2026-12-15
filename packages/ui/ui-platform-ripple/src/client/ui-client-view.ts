import type { UiEnvironment, UiPlan, UiRouteMatch, UiSlotView, UiView } from "@efkit/ui-platform";
import type { UiPayload } from "./ui-payload.js";

/** The browser's view of one route: every component reads the one client environment. */
export function uiClientView(
  plan: UiPlan,
  match: UiRouteMatch,
  payload: UiPayload,
  environment: UiEnvironment,
): UiView {
  const definition = plan.pages.get(match.route.page)!;
  // Slots come from the payload by name; the browser runs them in the one client environment.
  const slotsOf = (names: readonly string[]) =>
    Object.fromEntries(
      names.map((name) => {
        const slot = plan.slots.get(planSlot(plan, name)!);
        return [
          name,
          {
            component: slot!.component,
            environment,
            props: { params: payload.params, data: payload.slots[name] },
          } satisfies UiSlotView,
        ];
      }),
    );
  const hosts = [...(plan.chains.get(match.route.page) ?? []), match.route.page];
  const named = (host: (typeof hosts)[number]) =>
    (plan.layouts.get(host) ?? plan.pages.get(host))!.slots?.map(
      (slot) => plan.slots.get(slot)!.name,
    ) ?? [];
  return {
    layouts: hosts.slice(0, -1).map((layout, index) => ({
      component: plan.layouts.get(layout)!.component,
      environment,
      props: {
        data: payload.parents[index],
        parents: payload.parents.slice(0, index),
        params: payload.params,
        children: undefined,
        slots: slotsOf(named(layout)),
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
        slots: slotsOf(named(match.route.page)),
      },
    },
  };
}

/** The slot module a host declares under a name. */
function planSlot(plan: UiPlan, name: string) {
  for (const [module, definition] of plan.slots) {
    if (definition.name === name) {
      return module;
    }
  }
  return undefined;
}
