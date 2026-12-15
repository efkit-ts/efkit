import type { ConfiguredModule, ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import type { UiModuleOptions, UiOptions } from "../types/ui.js";
import { uiMetadata } from "../services/ui-metadata.js";

/** What `@UseUi` is built from: the module that records the routes, and any decorators it adds. */
export interface UiMount {
  /** The module that holds the routes in the module graph. */
  readonly module: {
    configure(options: UiModuleOptions): ConfiguredModule<ModuleClass, UiModuleOptions>;
  };
  /** More decorators for the application module, from the pages and layouts it serves. */
  readonly extra?: (served: {
    readonly pages: readonly ModuleClass[];
    readonly layouts: readonly ModuleClass[];
  }) => readonly ((target: ModuleClass) => void)[];
}

const isModule = (value: unknown): value is ModuleClass => typeof value === "function";

/** Splits the routes into the pages to serve and the layouts they render inside. */
const served = (routes: readonly ModuleClass[]) => {
  const pages: ModuleClass[] = [];
  const layouts: ModuleClass[] = [];
  for (const route of routes) {
    if (metadata.get(uiMetadata.page, route)) {
      pages.push(route);
    } else if (metadata.get(uiMetadata.layout, route)) {
      layouts.push(route);
    } else {
      throw new TypeError(
        `${route.name} must be marked with @Page() or @Layout() to be a UI route`,
      );
    }
  }
  return { pages, layouts };
};

/** Makes `@UseUi`: the routes are imported and recorded, and `extra` adds what serves them. */
export function makeUseUi(mount: UiMount) {
  return createDecorator<UiOptions>({
    name: "UseUi",
    input: "options-first",
    defaults: { routes: [] },
    check: (options) => {
      const { path = "/", routes } = options;
      if (typeof path !== "string" || !path.startsWith("/")) {
        throw new TypeError("UseUi path must start with /");
      }
      if (!Array.isArray(routes) && typeof routes !== "string") {
        throw new TypeError("UseUi routes must be an array of page and layout modules, or a path");
      }
      return { path, routes: Array.isArray(routes) ? [...routes] : routes };
    },
    decorate: (options) => {
      const known = options.known?.value;
      if (!known) {
        throw new TypeError("UseUi takes its routes as an array, not a generator");
      }
      if (typeof known.routes === "string") {
        throw new TypeError("UseUi routes by path needs the Vite plugin, which lists the modules");
      }
      if (known.routes.some((route) => !isModule(route))) {
        throw new TypeError("UseUi routes must be an array of page and layout modules");
      }
      const { pages, layouts } = served(known.routes);
      return [
        ...known.routes.map((route) => UseModule(route)),
        UseModule(
          mount.module.configure({
            routes: [...known.routes, ...layouts],
            path: known.path ?? "/",
          }),
        ),
        ...(mount.extra?.({ pages, layouts }) ?? []),
      ];
    },
  });
}
