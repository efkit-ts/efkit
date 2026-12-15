import type { ModuleClass } from "@efkit/core/contracts";
import { Module, SetMetadata, UseModule } from "@efkit/core";
import { applyDecorators, metadata } from "@efkit/core/extension";
import type { UiComponent, UiPageOptions } from "../types/ui.js";
import { joinUiPath } from "../lib/join-ui-path.js";
import { uiMetadata } from "../services/ui-metadata.js";
import { uiModuleView } from "../services/ui-module-view.js";

/**
 * Makes a module the page of one component: it declares the route, the layout and the parent
 * page, and `@UseUi` serves it over HTTP with the page's own `load()`.
 */
export function Page(
  component: UiComponent,
  path: string | UiPageOptions,
): (target: ModuleClass) => void {
  const options = typeof path === "string" ? { path } : path;
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Page requires a route starting with /");
  }
  const { parent } = options;
  const parentRoute = parent && metadata.get(uiMetadata.page, parent)?.route;
  if (parent && !parentRoute) {
    throw new TypeError(
      `${parent.name} must be marked with @Page() before ${options.path} nests in it`,
    );
  }
  const route = parentRoute ? joinUiPath(parentRoute, options.path) : options.path;
  return (target: ModuleClass): void => {
    applyDecorators(
      Module(),
      SetMetadata(
        uiMetadata.page,
        Object.freeze({ ...options, component, route, container: uiModuleView(target) }),
      ),
      ...(options.layout ? [UseModule(options.layout)] : []),
      ...(parent ? [UseModule(parent)] : []),
    )(target);
  };
}
