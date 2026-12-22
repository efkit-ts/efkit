import type { UiSlotView } from "@efkit/ui-platform";
import { slotElement } from "./slot-element.js";

/** Each slot of a host under its name, as the elements its markup renders. */
export function slotsOf(slots: Readonly<Record<string, UiSlotView>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(slots).map(([name, slot]) => [name, slotElement(slot)]));
}
