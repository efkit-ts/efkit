import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleClass,
  ModuleLifecycle,
  Token,
} from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import { Module, ModuleInfo } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken } from "@effex/core/extension";
import { EventBus, EventModule, eventMetadata } from "@effex/events";
import { Effect } from "effect";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingErrorReporter,
  MessagingModuleOptions,
} from "./types/messaging.js";
import type { MessagingConsumer, MessagingServerOptions } from "./types/server.js";
import { dispatchMessage } from "./events/dispatch-message.js";
import { messagingClient } from "./services/messaging-client.js";

interface Binding {
  readonly adapter: MessagingConsumer;
  readonly options: Pick<MessagingModuleOptions, "codec" | "envelope"> & {
    readonly handlers: readonly HandlerClass[];
  };
  readonly owner: ModuleClass;
}

const MessagingPlan = createToken<readonly Token<Binding>[]>("messaging/plan");

@Module({
  deps: [EventModule],
})
export class MessagingModule implements ModuleLifecycle<
  MessagingModuleOptions | MessagingServerOptions
> {
  static configure<const Deps extends readonly Token[] = []>(
    factory: (
      ...dependencies: ModuleFactoryArguments<Deps>
    ) => MessagingModuleOptions | MessagingServerOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof MessagingModule, MessagingModuleOptions | MessagingServerOptions> {
    return {
      module: MessagingModule,
      factory: factory as (...values: never[]) => MessagingModuleOptions | MessagingServerOptions,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(
    config: ModuleConfig<MessagingModuleOptions | MessagingServerOptions>,
    context: ApplicationHookContext,
  ) {
    const owners = EventModule.getHandlerOwners(context.get(ModuleInfo).graph);
    const reader = context.metadata;
    const tokens: Token<Binding>[] = [];
    const adapters = new Set<Token>();
    for (const registration of config.registrations) {
      if (registration.source !== "import") {
        continue;
      }
      const use = registration;
      const options = registration.options;
      if (options && "server" in options) {
        if ("mount" in options.server) {
          continue;
        }
        const token = createToken<Binding>("messaging/binding");
        const server = options.server;
        tokens.push(token);
        context.useLayer(
          {
            token,
            inject: server.inject ?? [],
            useEffect: (...dependencies: never[]) =>
              Effect.map(server.acquire(...dependencies), (adapter) => ({
                adapter,
                owner: use.owner,
                options: {
                  handlers: options.handlers,
                  codec: server.codec,
                  ...(server.envelope !== undefined && { envelope: server.envelope }),
                },
              })),
          },
          registration,
        );
        continue;
      }
      if (!options || !options.adapter || !options.client || !Array.isArray(options.handlers)) {
        throw new TypeError("Messaging requires an adapter, client token and handlers");
      }
      if (
        !options.codec ||
        typeof options.codec.encode !== "function" ||
        typeof options.codec.decode !== "function"
      ) {
        throw new TypeError("Messaging codec must provide encode and decode");
      }
      if (adapters.has(options.adapter)) {
        throw new Error("Messaging adapter is registered more than once");
      }
      adapters.add(options.adapter);
      for (const handler of options.handlers) {
        // OnError-marked handlers are error routes, not message events.
        if (reader.has(eventMetadata.errorMatch, handler)) {
          continue;
        }
        if (owners.get(handler) !== use.owner || !EventModule.getEvent(handler, reader)) {
          throw new Error(
            `${handler.name} must be a registered message handler owned by ${use.owner.name}`,
          );
        }
      }
      const token = createToken<Binding>("messaging/binding");
      tokens.push(token);
      context.useLayer(
        {
          token,
          inject: [options.adapter],
          useFactory: (adapter: MessagingAdapter): Binding => {
            if (
              !adapter ||
              typeof adapter.publish !== "function" ||
              typeof adapter.consume !== "function"
            ) {
              throw new TypeError("Messaging adapter must provide publish and consume");
            }
            return { adapter, options, owner: use.owner };
          },
        },
        registration,
      );
      context.useLayer(
        {
          token: options.client,
          inject: [options.adapter],
          useFactory: (adapter: MessagingAdapter): MessagingClient =>
            messagingClient(adapter, options.codec),
        },
        registration,
      );
    }
    context.useLayer(MessagingPlan, tokens);
  }

  onStartupStart(
    _config: ModuleConfig<MessagingModuleOptions | MessagingServerOptions>,
    context: ApplicationHookContext,
  ) {
    const bus = context.get(EventBus);
    const bindings = context.get(MessagingPlan).map((token) => context.get(token));
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      for (const { adapter, options, owner } of bindings) {
        // Frozen groups let the dispatcher cache its prepared selection plan.
        const dispatch = dispatchMessage(bus, owner, {
          ...options,
          handlers: Object.freeze([...options.handlers]),
        });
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
          ),
        );
      }
      yield* Effect.logInfo("Messaging consumers started").pipe(
        Effect.annotateLogs({ consumers: bindings.length }),
      );
    });
  }
}
