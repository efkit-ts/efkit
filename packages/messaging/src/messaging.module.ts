import { Module } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken } from "@effex/core/extension";
import { EventBus, EventModule } from "@effex/events";
import { EventTiming } from "@effex/core/runtime";
import { Effect } from "effect";
import { dispatchMessage } from "./events/dispatch-message.js";
import { messagingClient } from "./services/messaging-client.js";
import type {
  ApplicationHookContext,
  ConfigurableModule,
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
  Token,
} from "@effex/core/contracts";
import type {
  MessagingAdapter,
  MessagingClient,
  MessagingErrorReporter,
  MessagingModuleOptions,
} from "./types/messaging.js";

interface Binding {
  readonly adapter: MessagingAdapter;
  readonly options: MessagingModuleOptions;
  readonly owner: ModuleClass;
}

const MessagingPlan = createToken<readonly Token<Binding>[]>("messaging/plan");

@Module<ConfigurableModule<MessagingModuleOptions>>({ deps: [EventModule] })
export class MessagingModule implements ModuleLifecycle {
  static configure(
    _options: readonly MessagingModuleOptions[],
    graph: ModuleGraph,
  ): ModuleContribution {
    const uses = graph.uses.filter((use) => use.module === MessagingModule);
    const owners = EventModule.getHandlerOwners(graph);
    const tokens: Token<Binding>[] = [];
    const ownedProviders: NonNullable<ModuleContribution["ownedProviders"]>[number][] = [];
    const adapters = new Set<Token>();
    for (const use of uses) {
      const options = use.options as MessagingModuleOptions | undefined;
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
        if (owners.get(handler) !== use.owner || !EventModule.getEvent(handler, graph.metadata)) {
          throw new Error(
            `${handler.name} must be a registered message handler owned by ${use.owner.name}`,
          );
        }
      }
      const token = createToken<Binding>("messaging/binding");
      tokens.push(token);
      ownedProviders.push(
        {
          owner: use.owner,
          provider: {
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
        },
        {
          owner: use.owner,
          provider: {
            token: options.client,
            inject: [token],
            useFactory: (binding: Binding): MessagingClient =>
              messagingClient(binding.adapter, binding.options.codec),
          },
        },
      );
    }
    return {
      provide: [{ token: MessagingPlan, useValue: tokens }],
      ownedProviders,
      grants: tokens.map((token) => ({ owner: MessagingModule, token })),
    };
  }

  onStartupStart(context: ApplicationHookContext) {
    const bus = context.get(EventBus);
    const bindings = context.get(MessagingPlan).map((token) => context.get(token));
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      for (const { adapter, options, owner } of bindings) {
        const dispatch = dispatchMessage(bus, owner, options);
        const reportError: MessagingErrorReporter = (cause, step) =>
          bus.reportError(cause, { source: "messaging", module: owner, step });
        yield* background.start(
          adapter.consume(
            (record) =>
              EventTiming.join("messaging", "message", () =>
                Effect.andThen(
                  EventTiming.step("message.ready", () => readiness.ready).pipe(
                    Effect.catchCause((cause) => reportError(cause, "message.ready")),
                  ),
                  dispatch(record),
                ),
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
