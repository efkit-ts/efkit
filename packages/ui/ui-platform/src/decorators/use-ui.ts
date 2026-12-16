import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { DIContainer } from "@efkit/core/contracts";
import { metadata, methodDependency } from "@efkit/core/extension";
import { Get, UseHttp } from "@efkit/http";
import type { PageModule } from "../types/ui.js";
import { UiActionsHandler } from "../services/ui-actions-handler.js";
import { uiErrorHandler } from "../services/ui-error-handler.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { UiPayloadHandler } from "../services/ui-payload-handler.js";
import { UiRouteHandler } from "../services/ui-route-handler.js";
import { UiModule } from "../ui.module.js";
import { makeUseUi } from "./make-use-ui.js";

type Handler = Parameters<ReturnType<typeof Get>>[0];

/** Binds what a handler method returns to the instance Efkit constructs. */
const bind = <T>(klass: { prototype: object }, name: string, token: Token<T>) =>
  methodDependency(Object.getOwnPropertyDescriptor(klass.prototype, name)!.value, token);

/** One page's HTTP handler: `@Get` on the page's route, doing the prebuilt work of every page. */
const routeHandler = (page: ModuleClass): HandlerClass => {
  const definition = metadata.get(metadataTokens.page, page);
  if (!definition) {
    throw new TypeError(`${page.name} must be marked with @Page()`);
  }
  class Route extends UiRouteHandler {
    override page(): PageModule {
      return readPage(this);
    }
    override container(): DIContainer {
      return readContainer(this);
    }
  }
  const readPage = bind(Route, "page", page as Token<PageModule>);
  const readContainer = bind(Route, "container", DIContainer);
  Object.defineProperty(Route, "name", { value: `${page.name}Route` });
  Get(definition.path as Parameters<typeof Get>[0])(Route as Handler);
  return Route as unknown as HandlerClass;
};

/**
 * Mounts the UI in the application module: imports the pages and layouts and serves each page
 * with one `UseHttp`, a `@Get` handler per page under `path`, beside the route of the runtime's
 * server actions.
 */
export const UseUi = makeUseUi({
  module: UiModule,
  extra: ({ pages }) => [
    (target: ModuleClass) =>
      UseHttp({
        handlers: [...pages.map(routeHandler), UiPayloadHandler, UiActionsHandler],
        errorHandlers: [uiErrorHandler(target)],
      })(target),
  ],
});
