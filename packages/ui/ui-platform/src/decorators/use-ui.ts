import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { UseModule } from "@efkit/core";
import { DIContainer } from "@efkit/core/contracts";
import { createDecorator, metadata, methodDependency } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import type { UiOptions, UiPageModule } from "../types/ui.js";
import { UiActionsHandler } from "../services/ui-actions-handler.js";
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
  Get(definition.route as Parameters<typeof Get>[0])(Route as Handler);
  return Route as unknown as HandlerClass;
};

/**
 * Mounts pages in the application module: imports each page module and serves each with one
 * `UseHttp`, a `@Get` handler per page under `path`, beside the route of the runtime's server
 * actions.
 */
export const UseUi = createDecorator<UiOptions>({
  name: "UseUi",
  input: "options-first",
  defaults: { pages: [] },
  check: (options) => {
    const { path = "/", pages } = options;
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new TypeError("UseUi path must start with /");
    }
    if (!Array.isArray(pages) || pages.some((page) => typeof page !== "function")) {
      throw new TypeError("UseUi pages must be an array of page modules");
    }
    return { path, pages: [...pages] };
  },
  decorate: (options) => {
    const known = options.known?.value;
    if (!known) {
      throw new TypeError("UseUi takes its pages as an array, not a generator");
    }
    const pages = [...known.pages] as readonly ModuleClass[];
    return [
      ...pages.map((page) => UseModule(page)),
      UseModule(UiModule.configure({ pages, path: known.path ?? "/" })),
      UseHttp({ handlers: [...pages.map(routeHandler), UiActionsHandler] }),
    ];
  },
});
