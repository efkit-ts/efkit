import type { ModuleClass } from "@efkit/core/contracts";
import type { Environment, UiPlan, UiSlotView } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";
import { slotNamesOf } from "./ui-slot-names.js";

/**
 * The `@Slot`s of a page or layout, under the names it listed, in the one client environment.
 * `params` are the page's own, and none for a layout, which is shared by every page under it.
 */
export function clientSlots(
  plan: UiPlan,
  host: ModuleClass,
  params: Readonly<Record<string, string>>,
  payload: Payload,
  environment: Environment,
): Record<string, UiSlotView> {
  return Object.fromEntries(
    slotNamesOf(plan, host).map((name) => [
      name,
      {
        component: plan.slots.get(name)!.component,
        environment,
        props: { params, data: payload.slots[name] },
      } satisfies UiSlotView,
    ]),
  );
}
