import { UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule, UseMiddleware, declareTransportEvent } from "@effex/events";
import { HttpModule } from "../http.module.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { HttpRouteLifecycle } from "../events/route-lifecycle.js";
import { HttpRequestHandler } from "../events/request-handler.js";
import { HttpRequestModule } from "../events/request.module.js";
import { httpRequestHandler } from "../metadata/request-handler.js";
import { HttpResponseMiddleware } from "../middleware/response.js";
import { HttpMiddlewareId } from "../middleware/ids.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { UseHttpOptions } from "../types/http.js";

export function UseHttp(options: UseHttpOptions): (target: ModuleClass) => void {
  if (!Array.isArray(options.handlers)) {
    throw new TypeError("HTTP handlers must be an array");
  }
  const { handlers, errorHandlers, defaultErrorHandler, responseValidation, ...httpOptions } =
    options;

  @declareTransportEvent(Symbol("Request"))
  class Request extends HttpRequestHandler {}

  if (responseValidation !== false) {
    UseMiddleware(HttpResponseMiddleware, undefined, { id: HttpMiddlewareId.response })(Request);
  }

  return applyDecorators(
    (target) => metadata.set(httpRequestHandler, target, Request),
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
        handlers,
        lifecycle: HttpRouteLifecycle,
        ...(errorHandlers && { errorHandlers }),
        ...(defaultErrorHandler && { defaultErrorHandler }),
      },
      { shared: true },
    ),
  );
}
