import type { ModuleClass } from "@effex/core/contracts";
import { UseModule } from "@effex/core";
import { applyDecorators, SetMetadata } from "@effex/core/extension";
import { EventModule, UseMiddleware } from "@effex/events";
import type { UseHttpOptions } from "../types/http.js";
import { HttpRequestHandler } from "../events/request-handler.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { HttpRequestModule } from "../events/request.module.js";
import { HttpModule } from "../http.module.js";
import { httpRequestHandler } from "../metadata/request-handler.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import { HttpResponseMiddleware } from "../middleware/response.js";

export function UseHttp(options: UseHttpOptions): (target: ModuleClass) => void {
  if (!Array.isArray(options.handlers)) {
    throw new TypeError("HTTP handlers must be an array");
  }
  const { handlers, errorHandlers, defaultErrorHandler, responseValidation, ...httpOptions } =
    options;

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

  return applyDecorators(
    SetMetadata(httpRequestHandler, Request),
    UseModule(HttpRequestModule),
    UseModule(HttpModule, httpOptions),
    UseModule(
      EventModule,
      { handlers: [Request], lifecycle: HttpRequestLifecycle },
      { shared: true },
    ),
    UseModule(
      EventModule,
      {
        handlers: routeHandlers,
        lifecycle: HttpRequestLifecycle,
        ...(errorHandlers && { errorHandlers }),
        ...(defaultErrorHandler && { defaultErrorHandler }),
      },
      { shared: true },
    ),
  );
}
