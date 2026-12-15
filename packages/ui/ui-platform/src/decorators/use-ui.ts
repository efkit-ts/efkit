import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { UseModule } from "@efkit/core";
import { DIContainer } from "@efkit/core/contracts";
import { createDecorator, metadata, methodDependency } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import type { UiOptions, UiPageModule } from "../types/ui.js";
import { UiActionsHandler } from "../services/ui-actions-handler.js";
import { uiErrorHandler } from "../services/ui-error-handler.js";
import { uiMetadata } from "../services/ui-metadata.js";
import { UiRouteHandler } from "../services/ui-route-handler.js";
import { UiModule } from "../ui.module.js";

type Handler = Parameters<ReturnType<typeof Get>>[0];

/** Binds what a handler method returns to the instance Efkit constructs. */
const bind = <T>(klass: { prototype: object }, name: string, token: Token<T>) =>
  methodDependency(Object.getOwnPropertyDescriptor(klass.prototype, name)!.value, token);

/** One page's HTTP handler: `@Get` on the page's route, doing the prebuilt work of every page. */
const routeHandler = (page: ModuleClass): HandlerClass => {
  const definition = metadata.get(uiMetadata.page, page);
  if (!definition) {
    throw new TypeError(`${page.name} must be marked with @Page()`);
  }
  class Route extends UiRouteHandler {
    override page(): UiPageModule {
      return readPage(this);
    }
    override container(): DIContainer {
      return readContainer(this);
    }
  }
  const readPage = bind(Route, "page", page as Token<UiPageModule>);
  const readContainer = bind(Route, "container", DIContainer);
  Object.defineProperty(Route, "name", { value: `${page.name}Route` });
  Get(definition.path as Parameters<typeof Get>[0])(Route as Handler);
  return Route as unknown as HandlerClass;
};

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

/**
 * Mounts the UI in the application module: imports the pages and layouts and serves each page
 * with one `UseHttp`, a `@Get` handler per page under `path`, beside the route of the runtime's
 * server actions.
 */
export const UseUi = createDecorator<UiOptions>({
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
        UiModule.configure({ routes: [...known.routes, ...layouts], path: known.path ?? "/" }),
      ),
      (target: ModuleClass) =>
        UseHttp({
          handlers: [...pages.map(routeHandler), UiActionsHandler],
          errorHandlers: [uiErrorHandler(target)],
        })(target),
    ];
  },
});
