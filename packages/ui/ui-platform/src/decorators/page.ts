import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata, UseModule } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent, UiPageOptions, UiRouteDefinition } from "../types/ui.js";
import { uiMetadata } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";
import { hostSlots } from "./slots.js";

/** An `effect/ui` `Route` is marked by its type id, which is compared here without importing it. */
const isRoute = (value: unknown): value is UiRouteDefinition =>
  typeof value === "object" &&
  value !== null &&
  (value as Record<string, unknown>)["~effect/ui/Route"] === "~effect/ui/Route";

/**
 * Makes a module the page of one component, served on its route. It renders inside every layout
 * whose path is a prefix of that route, with its optional server-side `load()` and its slots.
 */
export function Page(
  component: UiComponent,
  path: string | UiPageOptions | UiRouteDefinition,
): (target: ModuleClass) => void {
  const options =
    typeof path === "string" ? { path } : isRoute(path) ? { path: path.path, route: path } : path;
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Page requires a route starting with /");
  }
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        uiMetadata.page,
        Object.freeze({
          ...options,
          path: options.path,
          component,
          container: uiModuleView(target),
        }),
      ),
      ...hostSlots(options.slots).map((slot) => UseModule(slot)),
    )(target);
  };
}
