import type { ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { DispatcherLifecycle, EventModule, UseDispatcher } from "@efkit/events";
import { Get, UseHttp } from "@efkit/http";
import type { ActionDefinition } from "../services/server-action.js";
import type { UiClass } from "../types/ui.js";
import { metadataTokens } from "../services/ui-metadata.js";
import { UiRouteHandler } from "../services/ui-route-handler.js";
import { UiModule } from "../ui.module.js";
import { makeUseUi } from "./make-use-ui.js";

type Handler = Parameters<ReturnType<typeof Get>>[0];

/** One page's HTTP handler: `@Get` on the page's route, doing the prebuilt work of every page. */
const routeHandler = (page: UiClass): HandlerClass => {
  const definition = metadata.get(metadataTokens.page, page);
  if (!definition) {
    throw new TypeError(`${page.name} must be marked with @Page()`);
  }
  class Route extends UiRouteHandler {
    override page(): UiClass {
      return page;
    }
  }
  Object.defineProperty(Route, "name", { value: `${page.name}Route` });
  Get(definition.path as Parameters<typeof Get>[0])(Route as Handler);
  return Route as unknown as HandlerClass;
};

/**
 * Mounts pages, layouts and slots under a prefix, in the module it decorates: each page is served
 * as a `@Get` handler under `@UseHttp`'s `server.url`, and every page, layout and slot with a
 * `handle()` is an event of this module, so it runs in this module's scope. The payload and
 * action routes are the application's own, mounted once.
 */
export const UseUi = makeUseUi({
  module: UiModule,
  extra: ({ prefix, pages, handlers, actions }) => [
    (target: ModuleClass) => {
      const loaders = handlers.filter(
        (handler) => typeof handler.prototype.handle === "function",
      ) as HandlerClass[];
      UseModule(EventModule.configure({ handlers: loaders, lifecycle: DispatcherLifecycle }), {
        shared: true,
      })(target);
      if (actions.length > 0) {
        // Each action's Schema validates what the browser sends before its handler runs.
        UseDispatcher({
          handlers: actions.map((handler) => ({
            handler,
            schema: (metadata.get(metadataTokens.action, handler) as ActionDefinition).input,
          })) as never,
        })(target);
      }
      UseHttp({ handlers: pages.map(routeHandler) }, { server: { url: prefix } })(target);
    },
  ],
});
