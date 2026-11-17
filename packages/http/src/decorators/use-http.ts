import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { HttpModule } from "../http.module.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import type { ModuleClass } from "@effex/core/contracts";
import type { UseHttpOptions } from "../types/http.js";

export function UseHttp(
  options: UseHttpOptions,
): (target: ModuleClass) => void {
  if (!Array.isArray(options.handlers))
    throw new TypeError("HTTP handlers must be an array");
  const { handlers, ...httpOptions } = options;

  return applyDecorators(
    UseModule(HttpModule, httpOptions),
    UseModule(
      EventModule,
      { handlers, lifecycle: HttpRequestLifecycle },
      { shared: true },
    ),
  );
}
