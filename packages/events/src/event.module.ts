import { EventBus } from "./services/event-bus.js";
import { configureEvents } from "./events/configure-events.js";
import { Module } from "@effex/core";
import type { ApplicationContext, ModuleContribution, ModuleGraph } from "@effex/core/contracts";
import type { EventModuleOptions } from "./types/events.js";

@Module()
export class EventModule {
  static configure(options: readonly EventModuleOptions[], graph: ModuleGraph): ModuleContribution {
    return configureEvents(options, graph, EventModule);
  }

  stop(context: ApplicationContext): void {
    context.get(EventBus).stop();
  }

  drain(context: ApplicationContext): Promise<void> {
    return context.get(EventBus).drain();
  }
}
