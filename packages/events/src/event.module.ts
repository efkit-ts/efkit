import { EventBus as EventDispatcher } from "./services/event-bus.js";
import { configureEvents } from "./events/configure-events.js";
import { Module } from "@effex/core";
import { Effect } from "effect";
import { metadata } from "@effex/core/extension";
import { eventMetadata } from "./metadata/metadata-keys.js";
import { registeredHandlers } from "./events/registered-handlers.js";
import type {
  ApplicationHookContext,
  ConfigurableModule,
  ModuleContribution,
  ModuleClass,
  ModuleGraph,
  ModuleLifecycle,
  MetadataReader,
  Class,
} from "@effex/core/contracts";
import type { EventModuleOptions, HandlerClass } from "./types/events.js";

@Module<ConfigurableModule<EventModuleOptions | undefined>>()
export class EventModule implements ModuleLifecycle {
  static getMiddleware(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.attached, target) ?? [];
  }

  static configure(
    options: readonly (EventModuleOptions | undefined)[],
    graph: ModuleGraph,
  ): ModuleContribution {
    return configureEvents(
      options.map((option) => option ?? {}),
      graph,
      EventModule,
    );
  }

  static getHandlerOwners(graph: ModuleGraph): ReadonlyMap<HandlerClass, ModuleClass> {
    const options = graph.uses
      .filter((use) => use.module === EventModule)
      .map((use) => use.options);
    return registeredHandlers(options, graph, EventModule);
  }

  static getHandlers(graph: ModuleGraph): readonly HandlerClass[] {
    return [...EventModule.getHandlerOwners(graph).keys()];
  }

  static getMatcher(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.matcher, target);
  }

  static getRoute(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.route, target);
  }

  static getEvent(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.event, target);
  }

  onStartupInit(context: ApplicationHookContext) {
    return Effect.logDebug("Event handlers initialized").pipe(
      Effect.annotateLogs({ handlers: context.get(EventDispatcher).handlerCount }),
    );
  }

  stop(context: ApplicationHookContext): void {
    context.get(EventDispatcher).stop();
  }

  drain(context: ApplicationHookContext): Promise<void> {
    return context.get(EventDispatcher).drain();
  }
}
