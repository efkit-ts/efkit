import { UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import { EventModule, UseMiddleware } from "@efkit/events";
import type { HttpServerOptions, UseHttpRoutes } from "../types/http.js";
import { HttpRequestHandler } from "../events/request-handler.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { HttpRequestModule } from "../events/request.module.js";
import { HttpModule } from "../http.module.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import { HttpResponseMiddleware } from "../middleware/response.js";

export const UseHttp = createDecorator<HttpServerOptions, UseHttpRoutes>({
  name: "UseHttp",
  input: "statics-first",
  defaults: {},
  decorate: (options, statics) => {
    const { handlers, errorHandlers, middleware, responseValidation, server } = statics;
    if (!Array.isArray(handlers)) {
      throw new TypeError("HTTP handlers must be an array");
    }

    class Request extends HttpRequestHandler {}

    if (responseValidation !== false) {
      UseMiddleware(HttpResponseMiddleware, undefined, { id: HttpMiddlewareId.response })(Request);
    }

    // The combined lifecycle puts the response stage on every route; the
    // built-in response middleware attaches per route handler (replaceable by
    // id) instead of relying on envelope merging.
    const routeHandlers =
      responseValidation === false
        ? handlers
        : handlers.map((handler) => {
            const attached = EventModule.getMiddleware(handler).some(
              (entry) =>
                entry.middleware === HttpResponseMiddleware &&
                entry.id === HttpMiddlewareId.response &&
                entry.replace === undefined,
            );
            if (!attached) {
              UseMiddleware(HttpResponseMiddleware, undefined, { id: HttpMiddlewareId.response })(
                handler,
              );
            }
            return handler;
          });
    const requestEvents = { handlers: [Request], lifecycle: HttpRequestLifecycle };
    const routeEvents = {
      handlers: routeHandlers,
      lifecycle: HttpRequestLifecycle,
      ...(middleware && { middleware }),
      ...(errorHandlers && { errorHandlers }),
    };

    return [
      UseModule(HttpRequestModule),
      UseModule(
        HttpModule.configure(function* () {
          const configured = yield* options;
          if (server !== undefined && configured.server !== undefined) {
            throw new TypeError("HTTP server must be configured only once");
          }
          return {
            ...configured,
            ...(server === undefined ? {} : { server }),
            handlers,
            requestHandler: Request,
          };
        }),
        { shared: true },
      ),
      UseModule(EventModule.configure(requestEvents), { shared: true }),
      UseModule(EventModule.configure(routeEvents), { shared: true }),
    ];
  },
});
