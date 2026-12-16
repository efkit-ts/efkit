import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";

/**
 * Makes a module a slot of this name: a component with an optional server-side `load()` that
 * every page or layout listing the name in `slots` renders. The slot is not served; it is mounted
 * with the application's `routes`, and its name is unique among the application's slots.
 */
export function Slot(component: UiComponent, name: string): (target: ModuleClass) => void {
  if (typeof name !== "string" || name === "") {
    throw new TypeError("@Slot requires a non-empty name");
  }
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        metadataTokens.slot,
        Object.freeze({ module: target, name, component, container: uiModuleView(target) }),
      ),
    )(target);
  };
}
