import type { ConfiguredModule, ModuleClass } from "@efkit/core/contracts";
import { UseModule } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import type { UiModuleOptions, UiOptions, UiRouteNamespace } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";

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

const isRouteModule = (value: unknown): value is ModuleClass =>
  isModule(value) &&
  (metadata.get(metadataTokens.page, value) !== undefined ||
    metadata.get(metadataTokens.layout, value) !== undefined ||
    metadata.get(metadataTokens.slot, value) !== undefined);

/** A route given as a module, or as the namespace of a file: the pages, layouts and slots it exports. */
function expand(route: ModuleClass | UiRouteNamespace): ModuleClass[] {
  if (isModule(route)) {
    return [route];
  }
  if (typeof route === "object" && route !== null) {
    return Object.values(route).filter(isRouteModule);
  }
  throw new TypeError(
    "UseUi routes must be page, layout and slot modules, or the namespaces of their files",
  );
}

/** Splits the routes into the pages to serve and the layouts they render inside; slots are only mounted. */
const served = (routes: readonly ModuleClass[]) => {
  const pages: ModuleClass[] = [];
  const layouts: ModuleClass[] = [];
  for (const route of routes) {
    if (metadata.get(metadataTokens.page, route)) {
      pages.push(route);
    } else if (metadata.get(metadataTokens.layout, route)) {
      layouts.push(route);
    } else if (!metadata.get(metadataTokens.slot, route)) {
      throw new TypeError(
        `${route.name} must be marked with @Page(), @Layout() or @Slot() to be a UI route`,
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
      if (!Array.isArray(routes) && typeof routes !== "string" && !(routes instanceof RegExp)) {
        throw new TypeError(
          "UseUi routes must be an array of page and layout modules, a glob or a RegExp",
        );
      }
      return { path, routes: Array.isArray(routes) ? [...routes] : routes };
    },
    decorate: (options) => {
      const known = options.known?.value;
      if (!known) {
        throw new TypeError("UseUi takes its routes as an array, not a generator");
      }
      if (typeof known.routes === "string" || known.routes instanceof RegExp) {
        throw new TypeError(
          "UseUi routes given as a glob or a RegExp need the Vite plugin, which lists the files",
        );
      }
      const routes = known.routes.flatMap(expand);
      const { pages, layouts } = served(routes);
      return [
        ...routes.map((route) => UseModule(route)),
        UseModule(
          mount.module.configure({
            routes: [...routes, ...layouts],
            path: known.path ?? "/",
          }),
        ),
        ...(mount.extra?.({ pages, layouts }) ?? []),
      ];
    },
  });
}
