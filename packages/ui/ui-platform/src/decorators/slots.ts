import type { ModuleClass } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { metadataTokens } from "../services/ui-metadata.js";

/** The slots a host renders, each checked to be marked with `@Slot()`. */
export function hostSlots(slots: readonly ModuleClass[] = []): readonly ModuleClass[] {
  return slots.map((slot) => {
    if (!metadata.get(metadataTokens.slot, slot)) {
      throw new TypeError(`${slot.name} must be marked with @Slot() before a host renders it`);
    }
    return slot;
  });
}
