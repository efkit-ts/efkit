import { UseModule } from "@efkit/core";
import { createDecorator } from "@efkit/core/extension";
import type { EventModuleOptions } from "../types/events.js";
import { EventModule } from "../event.module.js";

/** Shorthand for `UseModule(EventModule.configure(...))`: the options, or a generator that reads what it needs. */
export const UseEvents = createDecorator<EventModuleOptions>({
  name: "UseEvents",
  input: "options-first",
  defaults: {},
  decorate: (options) => [UseModule(EventModule.configure(options))],
});
