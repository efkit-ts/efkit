import type { ModuleClass } from "@efkit/core/contracts";
import type { UiEnvironment, UiPlan, UiSlotView, UiView } from "@efkit/ui-platform";
import { uiChains, uiMetadata } from "@efkit/ui-platform";
import type { UiPayload } from "./ui-payload.js";

/**
 * The browser's view of an error page the server wrote: the declaration it names, inside as many
 * of the layouts above the path as the server could load, in the one client environment.
 */
export function uiClientErrorView(
  plan: UiPlan,
  root: ModuleClass,
  payload: UiPayload & { readonly error: NonNullable<UiPayload["error"]> },
  environment: UiEnvironment,
): UiView {
  const declared = plan.metadata.get(uiMetadata.errorPages, root)?.[payload.error.page];
  if (!declared) {
    throw new Error(`The page has no error page ${payload.error.page} to hydrate`);
  }
  const chain = (
    uiChains([{ page: root, route: payload.path }], plan.layouts).get(root) ?? []
  ).slice(0, payload.parents.length);
  const slotsOf = (names: readonly string[]) =>
    Object.fromEntries(
      names.map((name) => {
        const slot = [...plan.slots.values()].find((definition) => definition.name === name)!;
        return [
          name,
          {
            component: slot.component,
            environment,
            props: { params: payload.params, data: payload.slots[name] },
          } satisfies UiSlotView,
        ];
      }),
    );
  return {
    layouts: chain.map((layout, index) => {
      const definition = plan.layouts.get(layout)!;
      return {
        component: definition.component,
        environment,
        props: {
          data: payload.parents[index],
          parents: payload.parents.slice(0, index),
          params: payload.params,
          children: undefined,
          slots: slotsOf(definition.slots?.map((slot) => plan.slots.get(slot)!.name) ?? []),
        },
      };
    }),
    page: {
      component: declared.component,
      environment,
      props: {
        params: payload.params,
        data: undefined,
        parents: payload.parents,
        context: payload.context,
        slots: {},
        status: payload.error.status,
      } as never,
    },
  };
}
