import { EventBus as EventDispatcher } from "./services/event-bus.js";
import { configureEvents } from "./events/configure-events.js";
import { Module } from "@effex/core";
import type {
  ApplicationHookContext,
  ModuleContribution,
  ModuleGraph,
} from "@effex/core/contracts";
import type { EventModuleOptions } from "./types/events.js";

@Module()
export class EventModule {
  static configure(options: readonly EventModuleOptions[], graph: ModuleGraph): ModuleContribution {
    return configureEvents(options, graph, EventModule);
  }

  stop(context: ApplicationHookContext): void {
    context.get(EventDispatcher).stop();
  }

  drain(context: ApplicationHookContext): Promise<void> {
    return context.get(EventDispatcher).drain();
  }
}
