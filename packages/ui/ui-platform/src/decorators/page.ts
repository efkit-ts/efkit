import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UiComponent, PageOptions, RouteDefinition } from "../types/ui.js";
import { checkSlotNames } from "../lib/check-slot-names.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";

/** An `effect/ui` `Route` is marked by its type id, which is compared here without importing it. */
const isRoute = (value: unknown): value is RouteDefinition =>
  typeof value === "object" &&
  value !== null &&
  (value as Record<string, unknown>)["~effect/ui/Route"] === "~effect/ui/Route";

/**
 * Makes a module the page of one component, served on its route. It renders inside every layout
 * whose path is a prefix of that route, with its optional server-side `load()` and its slots.
 */
export function Page(
  component: UiComponent,
  path: string | PageOptions | RouteDefinition,
): (target: ModuleClass) => void {
  const options =
    typeof path === "string" ? { path } : isRoute(path) ? { path: path.path, route: path } : path;
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Page requires a route starting with /");
  }
  checkSlotNames("@Page", options.slots);
  if (
    options.asSlot !== undefined &&
    (typeof options.asSlot !== "string" || options.asSlot === "")
  ) {
    throw new TypeError("@Page asSlot must be a non-empty slot name");
  }
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        metadataTokens.page,
        Object.freeze({
          ...options,
          path: options.path,
          component,
          container: uiModuleView(target),
        }),
      ),
    )(target);
  };
}
