import { EventBus as EventDispatcher } from "./services/event-bus.js";
import { configureEvents } from "./events/configure-events.js";
import { Module } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { eventMetadata } from "./metadata/metadata-keys.js";
import type {
  ApplicationHookContext,
  ModuleContribution,
  ModuleGraph,
  MetadataReader,
  Class,
} from "@effex/core/contracts";
import type { EventModuleOptions, HandlerClass } from "./types/events.js";

function isHandlerClass(value: unknown): value is HandlerClass {
  return typeof value === "function";
}

@Module()
export class EventModule {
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

  static getHandlers(graph: ModuleGraph): readonly HandlerClass[] {
    const handlers = new Set<HandlerClass>();
    for (const use of graph.uses) {
      if (use.module !== EventModule || use.options === undefined) continue;
      const options = use.options;
      if (typeof options !== "object" || options === null)
        throw new TypeError("EventModule options must be an object");
      if (!("handlers" in options) || options.handlers === undefined) continue;
      if (!Array.isArray(options.handlers)) throw new TypeError("Event handlers must be an array");
      const registered: readonly unknown[] = options.handlers;
      for (const handler of registered) {
        if (!isHandlerClass(handler)) throw new TypeError("Event handlers must be classes");
        handlers.add(handler);
      }
    }
    return [...handlers];
  }

  stop(context: ApplicationHookContext): void {
    context.get(EventDispatcher).stop();
  }

  drain(context: ApplicationHookContext): Promise<void> {
    return context.get(EventDispatcher).drain();
  }
}
