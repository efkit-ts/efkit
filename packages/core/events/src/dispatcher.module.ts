import type {
  ConfiguredModule,
  ApplicationHookContext,
  LazyOptions,
  ModuleContext,
  ModuleLifecycle,
} from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import type { HandlerClass } from "./types/events.js";
import { EventModule } from "./event.module.js";
import { eventMetadata } from "./metadata/metadata-keys.js";
import { Dispatcher } from "./services/dispatcher.js";
import { EventBus } from "./services/event-bus.js";

interface DispatcherModuleOptions {
  readonly handlers: readonly HandlerClass[];
}

@Module({ deps: [EventModule], unique: true })
export class DispatcherModule implements ModuleLifecycle<DispatcherModuleOptions> {
  static configure(
    options: LazyOptions<DispatcherModuleOptions>,
  ): ConfiguredModule<typeof DispatcherModule, DispatcherModuleOptions> {
    return { module: DispatcherModule, options };
  }

  onStartupInit(module: ModuleContext<DispatcherModuleOptions>, app: ApplicationHookContext) {
    const handlers = new Map(
      module.uses
        .flatMap((use) => use.options?.handlers ?? [])
        .map((handler) => [handler, EventModule.getEvent(handler, app.metadata) ?? handler]),
    );
    // A handler is also reached by the exact event name its `@On` declares.
    const names = new Map<string, HandlerClass>();
    for (const handler of handlers.keys()) {
      const matcher = app.metadata.get(eventMetadata.declaration, handler)?.matcher;
      if (matcher?.kind !== "text") {
        continue;
      }
      if (names.has(matcher.text)) {
        throw new Error(`Dispatcher event "${matcher.text}" is registered more than once`);
      }
      names.set(matcher.text, handler);
    }
    module.useLayer({
      token: Dispatcher,
      *use() {
        return new Dispatcher(yield* serviceKey(EventBus), handlers, names);
      },
    });
  }
}
