import type { ModuleClass } from "@efkit/core/contracts";
import type { UiPlan } from "../services/ui-server.js";
import type { UiClass } from "../types/ui.js";
import type { Environment, UiView } from "../types/ui.js";
import type { Payload } from "./payload.js";
import { layoutChains } from "../lib/ui-chains.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { clientSlots } from "./client-slots.js";

/**
 * The browser's view of an error page the server wrote: the declaration it names, inside as many
 * of the layouts above the path as the server could load, in the one client environment.
 */
export function clientErrorView(
  plan: UiPlan,
  root: ModuleClass,
  payload: Payload & { readonly error: NonNullable<Payload["error"]> },
  environment: Environment,
): UiView {
  const declared = plan.metadata.get(metadataTokens.errorPages, root)?.[payload.error.page];
  if (!declared) {
    throw new Error(`The page has no error page ${payload.error.page} to hydrate`);
  }
  const page = root as UiClass;
  const chain = (layoutChains([{ page, route: payload.path }], plan.layouts).get(page) ?? []).slice(
    0,
    payload.parents.length,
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
          children: undefined,
          slots: clientSlots(plan, layout, {}, payload, environment),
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
