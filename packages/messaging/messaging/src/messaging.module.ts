import type {
  ApplicationHookContext,
  ConfiguredModule,
  LazyOptions,
  ModuleContext,
  ModuleLifecycle,
  ModuleUse,
  Token,
} from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { ApplicationReadiness, BackgroundWork, resolveAdapter } from "@efkit/core/extension";
import { EventBus, EventModule, eventPrefix } from "@efkit/events";
import * as Effect from "effect/Effect";
import type {
  MessagingAdapter,
  MessagingErrorReporter,
  MessagingModuleOptions,
} from "./types/messaging.js";
import { dispatchMessage } from "./events/dispatch-message.js";

interface Binding {
  readonly use: ModuleUse<MessagingModuleOptions>;
  readonly adapter: Token<MessagingAdapter>;
}

@Module({
  deps: [EventModule],
})
export class MessagingModule implements ModuleLifecycle<MessagingModuleOptions> {
  #bindings: readonly Binding[] = [];

  static configure(
    options: LazyOptions<MessagingModuleOptions>,
  ): ConfiguredModule<typeof MessagingModule, MessagingModuleOptions> {
    return { module: MessagingModule, options };
  }

  onStartupInit(module: ModuleContext<MessagingModuleOptions>) {
    const adapters = new Set<Token>();
    this.#bindings = module.uses
      .filter((use) => use.source === "import")
      .map((use) => {
        const options = use.options;
        if (!options || !options.adapter || !Array.isArray(options.handlers)) {
          throw new TypeError("Messaging requires an adapter and handlers");
        }
        if (
          options.codec &&
          (typeof options.codec.encode !== "function" || typeof options.codec.decode !== "function")
        ) {
          throw new TypeError("Messaging codec must provide encode and decode");
        }
        if (adapters.has(options.adapter)) {
          throw new Error("Messaging adapter is registered more than once");
        }
        adapters.add(options.adapter);
        return { use, adapter: resolveAdapter(module, use) };
      });
  }

  onStartupStart(module: ModuleContext<MessagingModuleOptions>, app: ApplicationHookContext) {
    const bus = module.get(EventBus);
    // A CloudEvents `type` is `<prefix>.messaging.<event>`; the prefix is the application's.
    const prefix = eventPrefix(app.config.app?.name);
    const bindings = this.#bindings.map(({ use, adapter }) => {
      const { owner, options } = use;
      for (const handler of options!.handlers) {
        if (bus.ownerOf(handler) !== owner || !EventModule.getEvent(handler, app.metadata)) {
          throw new Error(
            `${handler.name} must be a registered message handler owned by ${owner.name}`,
          );
        }
      }
      return { use, adapter: module.get(adapter) };
    });
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      for (const { use, adapter } of bindings) {
        const { owner, options } = use;
        if (typeof adapter?.consume !== "function") {
          throw new TypeError("Messaging adapter must provide consume");
        }
        const codec = options?.codec ?? adapter.codec;
        // Frozen groups let the dispatcher cache its prepared selection plan.
        const handlers = Object.freeze([...options!.handlers]);
        // A transport that dispatches for itself never calls this, and needs no codec here.
        const dispatch = codec
          ? dispatchMessage(bus, owner, {
              codec,
              handlers,
              prefix,
            })
          : () =>
              Effect.die(
                new TypeError("Messaging requires a codec in its options or from its adapter"),
              );
        const reportError: MessagingErrorReporter = (cause, step) =>
          bus.reportError(cause, { source: "messaging", module: owner, step });
        yield* background.start(
          adapter.consume(
            (record) =>
              Effect.andThen(
                Effect.catchCause(readiness.ready, (cause) => reportError(cause, "message.ready")),
                dispatch(record),
              ),
            reportError,
            { bus, owner, handlers, ready: readiness.ready, prefix },
          ),
        );
      }
      yield* Effect.logInfo("Messaging consumers started").pipe(
        Effect.annotateLogs({ consumers: bindings.length }),
      );
    });
  }
}
