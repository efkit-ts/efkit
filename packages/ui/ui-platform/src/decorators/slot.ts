import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent, SlotOptions } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";

/**
 * Makes a module a slot: a component its host page or layout renders under the module's name,
 * with an optional server-side `load()`. The slot is not served; a host names it in `slots`.
 */
export function Slot(
  component: UiComponent,
  options: SlotOptions = {},
): (target: ModuleClass) => void {
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        metadataTokens.slot,
        Object.freeze({
          name: options.name ?? target.name,
          component,
          when: options.when,
          container: uiModuleView(target),
        }),
      ),
    )(target);
  };
}
