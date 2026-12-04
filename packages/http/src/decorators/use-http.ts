import type { ModuleClass, Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import { UseModule } from "@efkit/core";
import { applyDecorators, lazyModule } from "@efkit/core/extension";
import { EventModule, UseMiddleware } from "@efkit/events";
import type { HttpServerOptions, UseHttpOptions } from "../types/http.js";
import { HttpRequestHandler } from "../events/request-handler.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { HttpRequestModule } from "../events/request.module.js";
import { HttpModule } from "../http.module.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import { HttpResponseMiddleware } from "../middleware/response.js";

export function UseHttp<const Deps extends readonly Token[] = []>(
  options: UseHttpOptions<Deps>,
): (target: ModuleClass) => void {
  if (!Array.isArray(options.handlers)) {
    throw new TypeError("HTTP handlers must be an array");
  }
  const { handlers, errorHandlers, middleware, responseValidation, ...httpOptions } = options;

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

  return applyDecorators(
    UseModule(HttpRequestModule),
    UseModule(
      lazyModule(HttpModule, httpOptions as LazyOptions<HttpServerOptions>, (resolved) => ({
        ...resolved,
        handlers,
        requestHandler: Request,
      })),
    ),
    UseModule(
      EventModule.configure(() => requestEvents),
      { shared: true },
    ),
    UseModule(
      EventModule.configure(() => routeEvents),
      { shared: true },
    ),
  );
}
