import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import { UseModule } from "@efkit/core";
import { lazyModule } from "@efkit/core/extension";
import type { EventModuleOptions } from "../types/events.js";
import { EventModule } from "../event.module.js";

/** Shorthand for `UseModule(EventModule.configure(...))`: options, or `{ inject, useFactory }`. */
export function UseEvents<const Deps extends readonly Token[] = []>(
  options: LazyOptions<EventModuleOptions, Deps> = {},
) {
  return UseModule(lazyModule(EventModule, options));
}
