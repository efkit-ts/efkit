import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleContext,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleLifecycle,
  Token,
} from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { ApplicationReadiness, BackgroundWork, resolveAdapter } from "@efkit/core/extension";
import { EventBus, EventModule } from "@efkit/events";
import { Effect } from "effect";
import type { RpcAdapter, RpcModuleOptions, RpcRegistration } from "./types/rpc.js";

interface Group {
  readonly adapter: Token<RpcAdapter>;
  readonly registrations: RpcRegistration[];
}

@Module({ deps: [EventModule] })
export class RpcModule implements ModuleLifecycle<RpcModuleOptions> {
  #groups: readonly Group[] = [];

  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => RpcModuleOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof RpcModule, RpcModuleOptions> {
    return {
      module: RpcModule,
      factory: factory as (...values: never[]) => RpcModuleOptions,
      ...(inject ? { inject } : {}),
    };
  }

  /** Registrations that select the same adapter token are served by one adapter, on one listener. */
  onStartupInit(module: ModuleContext<RpcModuleOptions>) {
    const groups = new Map<Token<RpcAdapter>, Group>();
    for (const use of module.uses.filter((item) => item.source === "import")) {
      const options = use.options;
      if (!options?.adapter || !Array.isArray(options.handlers)) {
        throw new TypeError("UseRpc requires an adapter and handlers");
      }
      const group = groups.get(options.adapter) ?? {
        adapter: resolveAdapter(module, use),
        registrations: [],
      };
      group.registrations.push({ owner: use.owner, handlers: options.handlers });
      groups.set(options.adapter, group);
    }
    this.#groups = [...groups.values()];
  }

  onStartupStart(module: ModuleContext<RpcModuleOptions>, app: ApplicationHookContext) {
    const bus = module.get(EventBus);
    for (const { registrations } of this.#groups) {
      for (const { owner, handlers } of registrations) {
        for (const handler of handlers) {
          if (bus.ownerOf(handler) !== owner || !EventModule.getEvent(handler, app.metadata)) {
            throw new Error(
              `${handler.name} must be a registered RPC handler owned by ${owner.name}`,
            );
          }
        }
      }
    }
    const groups = this.#groups.map(({ adapter, registrations }) => ({
      adapter: module.get(adapter),
      registrations,
    }));
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      for (const { adapter, registrations } of groups) {
        if (typeof adapter?.serve !== "function") {
          throw new TypeError("RPC adapter must provide serve");
        }
        yield* background.start(
          adapter.serve({ bus, metadata: app.metadata, registrations, ready: readiness.ready }),
        );
      }
    });
  }
}
