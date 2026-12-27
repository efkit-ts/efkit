import { SetMetadata } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiClass, UiComponent } from "../types/ui.js";
import { defineSlotName } from "../lib/define-slot-name.js";
import { metadataTokens } from "../services/ui-metadata.js";

/**
 * Makes a handler a slot of this name: a component with an optional server-side `handle()` that
 * every page or layout listing the name in `slots` renders. The slot is not served; it is mounted
 * with its module's `routes`, and its name is unique among the application's slots. The class
 * gets a static `slot()` that returns the name.
 */
export function Slot(component: UiComponent, name: string): (target: UiClass) => void {
  if (typeof name !== "string" || name === "") {
    throw new TypeError("@Slot requires a non-empty name");
  }
  return (target) => {
    defineSlotName(target, name);
    applyDecorators(
      SetMetadata(
        metadataTokens.slot,
        Object.freeze({ module: target, name, component: component as UiComponent }),
      ),
    )(target);
  };
}
