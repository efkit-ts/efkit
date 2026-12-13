import type {
  ApplicationHookContext,
  ConfiguredModule,
  LazyOptions,
  ModuleContext,
  ModuleClass,
  ModuleGraph,
  ModuleLifecycle,
  MetadataReader,
  Class,
} from "@efkit/core/contracts";
import type { Duration } from "effect";
import { Module } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import type {
  AppMiddlewareEntry,
  EventModuleOptions,
  EventUse,
  HandlerClass,
} from "./types/events.js";
import { configureEvents } from "./events/configure-events.js";
import { registeredHandlers } from "./events/registered-handlers.js";
import { toBudget } from "./events/to-budget.js";
import { eventMetadata } from "./metadata/metadata-keys.js";
import { EventBus as EventDispatcher } from "./services/event-bus.js";

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly events: {
      readonly timeout?: Duration.Input;
      /** Middleware that applies to every handler of the application. */
      readonly middleware?: readonly AppMiddlewareEntry[];
    };
  }
}

@Module({ namespace: "efkit", name: "events" })
export class EventModule implements ModuleLifecycle<EventModuleOptions> {
  static getMiddleware(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.attached, target) ?? [];
  }

  static configure(
    options: LazyOptions<EventModuleOptions>,
  ): ConfiguredModule<typeof EventModule, EventModuleOptions> {
    return { module: EventModule, options };
  }

  static getHandlerOwners(graph: ModuleGraph): ReadonlyMap<HandlerClass, ModuleClass> {
    const uses = graph.uses.filter((use) => use.module === EventModule) as readonly EventUse[];
    return registeredHandlers(uses, (target) => graph.modules.includes(target));
  }

  static getHandlers(graph: ModuleGraph): readonly HandlerClass[] {
    return [...EventModule.getHandlerOwners(graph).keys()];
  }

  static getMatcher(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.declaration, target)?.matcher;
  }

  static getEvent(target: Class, reader: MetadataReader = metadata) {
    return reader.get(eventMetadata.declaration, target)?.key;
  }

  onStartupInit(module: ModuleContext<EventModuleOptions>, app: ApplicationHookContext) {
    const settings = module.hasModuleSetting("events")
      ? module.getModuleSetting("events")
      : undefined;
    const plan = configureEvents(module.uses, app.metadata, module.module, app.root, {
      timeout:
        settings?.timeout === undefined ? undefined : toBudget(settings.timeout, "events.timeout"),
      middleware: settings?.middleware,
    });
    for (const [service, owners] of plan.services) {
      for (const owner of owners) {
        // App-wide middleware is EventModule's own; the rest is handed over by its registrar.
        if (owner === module.module) {
          module.useLayer(service);
        } else {
          module.useLayer(
            service,
            module.uses.find((use) => use.owner === owner)!,
          );
        }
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
