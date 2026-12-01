import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import { UseModule } from "@effex/core";
import { lazyModule } from "@effex/core/extension";
import type { EventModuleOptions } from "../types/events.js";
import { EventModule } from "../event.module.js";

/** Shorthand for `UseModule(EventModule.configure(...))`: options, or `{ inject, useFactory }`. */
export function UseEvents<const Deps extends readonly Token[] = []>(
  options: LazyOptions<EventModuleOptions, Deps> = {},
) {
  return UseModule(lazyModule(EventModule, options));
}
