import { UseModule } from "@effex/core";
import type { EventModuleOptions } from "../types/events.js";
import { EventModule } from "../event.module.js";

/** Shorthand for `UseModule(EventModule.configure(() => options))`. */
export function UseEvents(options: EventModuleOptions = {}) {
  return UseModule(EventModule.configure(() => options));
}
