import type { ModuleClass } from "@efkit/core/contracts";
import type { UiPlan } from "@efkit/ui-platform";

/** The `@Slot`s a page or layout lists, in the order it listed them. */
export function slotNamesOf(plan: UiPlan, host: ModuleClass): readonly string[] {
  return ((plan.layouts.get(host) ?? plan.pages.get(host))?.slots ?? []).filter((name) =>
    plan.slots.has(name),
  );
}
