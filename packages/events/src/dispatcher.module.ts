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
    module.useLayer({
      token: Dispatcher,
      *use() {
        return new Dispatcher(yield* serviceKey(EventBus), handlers);
      },
    });
  }
}
