import type {
  ApplicationHookContext,
  ConfiguredModule,
  ModuleConfig,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleClass,
  ModuleGraph,
  ModuleLifecycle,
  ModuleOptions,
  Token,
} from "@effex/core/contracts";
import type { EventLifecycle } from "@effex/events";
import { Module, ModuleInfo } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { inspectModuleGraph } from "@effex/core/runtime";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import type { RpcServerPlan, UseRpcOptions } from "./types/rpc.js";
import { RpcLifecycle } from "./events/lifecycle.js";

const bindingsToken = createToken<readonly Token<RpcServerPlan>[]>("rpc/bindings");

function compilePlans(graph: ModuleGraph) {
  const namespaces = new Set<string>();
  const plans: {
    readonly owner: ModuleClass;
    readonly namespace: string;
    readonly plan: RpcServerPlan;
  }[] = [];
  for (const use of graph.uses) {
    if (use.module !== RpcModule) {
      continue;
    }
    const options = use.options as UseRpcOptions;
    if (namespaces.has(options.namespace)) {
      throw new Error(`RPC namespace ${options.namespace} is registered more than once`);
    }
    namespaces.add(options.namespace);
    const plan = options.server.compile(graph, {
      ...options,
      lifecycle: RpcModule.resolveLifecycle(options.lifecycle),
      owner: use.owner,
    });
    plans.push({ owner: use.owner, namespace: options.namespace, plan });
  }
  return plans;
}

@Module({ deps: [EventModule] })
export class RpcModule implements ModuleLifecycle<UseRpcOptions> {
  static resolveLifecycle(lifecycle: EventLifecycle = RpcLifecycle): EventLifecycle {
    if (
      !lifecycle ||
      !Array.isArray(lifecycle.before) ||
      !Array.isArray(lifecycle.after) ||
      [...lifecycle.before, ...lifecycle.after].some(
        (stage: unknown) => typeof stage !== "string" || stage.trim() === "",
      )
    ) {
      throw new TypeError(
        "RPC lifecycle must declare before and after arrays of nonempty stage names",
      );
    }
    return lifecycle;
  }

  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => UseRpcOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof RpcModule, UseRpcOptions> {
    return {
      module: RpcModule,
      factory: factory as (...values: never[]) => UseRpcOptions,
      ...(inject ? { inject } : {}),
    };
  }

  onStartupInit(config: ModuleConfig<UseRpcOptions>, context: ApplicationHookContext) {
    const bindings: Token<RpcServerPlan>[] = [];
    for (const { owner, namespace, plan } of compilePlans(context.get(ModuleInfo).graph)) {
      const registration = config.registrations.find((entry) => entry.owner === owner);
      if (!registration) {
        throw new Error(`Missing RpcModule registration for ${owner.name}`);
      }
      const token = createToken<RpcServerPlan>(`rpc/${namespace}`);
      bindings.push(token);
      context.useLayer(
        {
          token,
          inject: plan.inject ?? [],
          useFactory: (...dependencies: never[]): RpcServerPlan => ({
            schema: plan.schema,
            start: (bus) => plan.start(bus, ...dependencies),
          }),
        },
        registration,
      );
    }
    context.useLayer(bindingsToken, bindings);
  }

  static getSchemas<M extends ModuleClass>(root: M, ...configuration: ModuleOptions<M>) {
    const graph = inspectModuleGraph(root, metadata.fork(), configuration);
    return compilePlans(graph).map(({ plan }) => plan.schema);
  }

  onStartupStart(_config: ModuleConfig<UseRpcOptions>, context: ApplicationHookContext) {
    const bus = context.get(EventBus);
    const plans = context.get(bindingsToken).map((token) => context.get(token));
    return Effect.gen(function* () {
      const background = yield* BackgroundWork;
      const readiness = yield* ApplicationReadiness;
      for (const plan of plans) {
        yield* background.start(
          plan.start(bus).pipe(Effect.provideService(ApplicationReadiness, readiness)),
        );
      }
    });
  }
}
