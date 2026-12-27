import type { UiSlotView } from "@efkit/ui-platform";
import { slotElement } from "./slot-element.js";

/** Each slot of a host under its name, as the elements its markup renders; undefined when there are none. */
export function slotsOf(
  slots: Readonly<Record<string, UiSlotView>>,
): Record<string, unknown> | undefined {
  let result: Record<string, unknown> | undefined;
  for (const name in slots) {
    if (!Object.prototype.hasOwnProperty.call(slots, name)) {
      continue;
    }
    (result ??= {})[name] = slotElement(slots[name]!);
  }
  return result;
}
