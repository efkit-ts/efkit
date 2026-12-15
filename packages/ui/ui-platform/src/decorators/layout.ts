import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata, UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent, UiLayoutOptions } from "../types/ui.js";
import { uiLayoutPath } from "../lib/ui-layout-path.js";
import { uiMetadata } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";
import { hostSlots } from "./slots.js";

/**
 * Makes a module the shell of one component over a route prefix. Every page whose route sits
 * under `path` renders inside it, inside any layout it sits under itself; an optional `load()`
 * gives its component its data.
 */
export function Layout(
  component: UiComponent,
  path: string | UiLayoutOptions,
): (target: ModuleClass) => void {
  const options = typeof path === "string" ? { path } : path;
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Layout requires a path starting with /");
  }
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        uiMetadata.layout,
        Object.freeze({
          ...options,
          path: uiLayoutPath(options.path),
          component,
          container: uiModuleView(target),
        }),
      ),
      ...hostSlots(options.slots).map((slot) => UseModule(slot)),
    )(target);
  };
}
