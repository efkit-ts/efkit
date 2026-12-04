import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleContext,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleClass,
  ModuleGraph,
  ModuleLifecycle,
  MetadataReader,
  Class,
  Token,
} from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import type { EventModuleOptions, EventUse, HandlerClass } from "./types/events.js";
import { configureEvents } from "./events/configure-events.js";
import { registeredHandlers } from "./events/registered-handlers.js";
import { eventMetadata } from "./metadata/metadata-keys.js";
import { EventBus as EventDispatcher } from "./services/event-bus.js";

@Module()
export class EventModule implements ModuleLifecycle<EventModuleOptions> {
  static getMiddleware(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.attached, target) ?? [];
  }

  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => EventModuleOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof EventModule, EventModuleOptions> {
    return {
      module: EventModule,
      factory: factory as (...values: never[]) => EventModuleOptions,
      ...(inject ? { inject } : {}),
    };
  }

  static getHandlerOwners(graph: ModuleGraph): ReadonlyMap<HandlerClass, ModuleClass> {
    const uses = graph.uses.filter((use) => use.module === EventModule) as readonly EventUse[];
    return registeredHandlers(uses, (target) => graph.modules.includes(target));
  }

  static getHandlers(graph: ModuleGraph): readonly HandlerClass[] {
    return [...EventModule.getHandlerOwners(graph).keys()];
  }

  static getMatcher(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.matcher, target);
  }

  static getEvent(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.event, target);
  }

  onStartupInit(module: ModuleContext<EventModuleOptions>, app: ApplicationHookContext) {
    const plan = configureEvents(module.uses, app.metadata, module.module, app.root);
    for (const [service, owners] of plan.services) {
      for (const owner of owners) {
        module.useLayer(
          service,
          module.uses.find((use) => use.owner === owner)!,
        );
      }
    }
    module.useLayer(plan.provider);
  }

  onStartupStart(module: ModuleContext<EventModuleOptions>) {
    module.logger.debug(`Event handlers initialized: ${module.get(EventDispatcher).handlerCount}`);
  }

  onShutdownStop(module: ModuleContext<EventModuleOptions>): void {
    module.get(EventDispatcher).stop();
  }

  onShutdownDrain(module: ModuleContext<EventModuleOptions>): Promise<void> {
    return module.get(EventDispatcher).drain();
  }
}
