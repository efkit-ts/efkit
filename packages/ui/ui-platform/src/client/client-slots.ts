import type { UiPlan } from "../services/ui-server.js";
import type { UiClass } from "../types/ui.js";
import type { Environment, UiSlotView } from "../types/ui.js";
import type { Payload } from "./payload.js";
import { slotNamesOf } from "./slot-names.js";

/**
 * The `@Slot`s of a page or layout, under the names it listed, in the one client environment.
 * `params` are the page's own, and none for a layout, which is shared by every page under it.
 */
export function clientSlots(
  plan: UiPlan,
  host: UiClass,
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
