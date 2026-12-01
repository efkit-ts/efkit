import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleClass,
  ModuleContext,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleLifecycle,
  ModuleOptions,
  Token,
} from "@effex/core/contracts";
import { Module } from "@effex/core";
import {
  ApplicationReadiness,
  BackgroundWork,
  metadata,
  resolveAdapter,
} from "@effex/core/extension";
import { inspectModuleGraph } from "@effex/core/runtime";
import { EventBus, EventModule, eventMetadata } from "@effex/events";
import { Effect } from "effect";
import type {
  RpcAdapter,
  RpcAdapterDefinition,
  RpcModuleOptions,
  RpcRegistration,
  RpcSchema,
} from "./types/rpc.js";
import { rpcDeclarations } from "./metadata/declarations.js";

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

  /** The documents the declarations describe (protobuf, OpenAPI, WSDL), without opening a listener. */
  static getSchemas<M extends ModuleClass>(
    root: M,
    ...configuration: ModuleOptions<M>
  ): readonly RpcSchema[] {
    const graph = inspectModuleGraph(root, metadata.fork(), configuration);
    const definitions = new Map<Token<RpcAdapter>, RpcAdapterDefinition>();
    const registrations = new Map<Token<RpcAdapter>, RpcRegistration[]>();
    for (const owner of graph.modules) {
      for (const { adapter, definition, handlers } of graph.metadata.get(rpcDeclarations, owner) ??
        []) {
        if (definition) {
          definitions.set(adapter, definition);
        }
        registrations.set(adapter, [...(registrations.get(adapter) ?? []), { owner, handlers }]);
      }
    }
    return [...definitions].flatMap(([adapter, definition]) =>
      definition.describe
        ? [definition.describe(registrations.get(adapter) ?? [], graph.metadata)]
        : [],
    );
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
          // OnError-marked handlers are error routes, not RPC methods.
          if (app.metadata.has(eventMetadata.errorMatch, handler)) {
            continue;
          }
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
