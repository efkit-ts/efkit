import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata, UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent, UiLayoutOptions } from "../types/ui.js";
import { uiMetadata } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";

/** Makes a module the shell of one component, inside the layout it names. */
export function Layout(
  component: UiComponent,
  options: UiLayoutOptions = {},
): (target: ModuleClass) => void {
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        uiMetadata.layout,
        Object.freeze({ ...options, component, container: uiModuleView(target) }),
      ),
      ...(options.parent ? [UseModule(options.parent)] : []),
    )(target);
  };
}
