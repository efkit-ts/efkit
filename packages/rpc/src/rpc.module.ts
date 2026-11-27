import type {
  ApplicationHookContext,
  ConfigurableModule,
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
  ModuleOptions,
  Token,
} from "@effex/core/contracts";
import type { EventLifecycle } from "@effex/events";
import { Module } from "@effex/core";
import { ApplicationReadiness, BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { createModuleRuntime } from "@effex/core/runtime";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import type { RpcServerPlan, UseRpcOptions } from "./types/rpc.js";
import { RpcLifecycle } from "./events/lifecycle.js";

const plansToken = createToken<readonly RpcServerPlan[]>("rpc/plans");
const bindingsToken = createToken<readonly Token<RpcServerPlan>[]>("rpc/bindings");

@Module<ConfigurableModule<UseRpcOptions>>({ deps: [EventModule] })
export class RpcModule implements ModuleLifecycle {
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

  static configure(_options: readonly UseRpcOptions[], graph: ModuleGraph): ModuleContribution {
    const namespaces = new Set<string>();
    const plans: RpcServerPlan[] = [];
    const bindings: Token<RpcServerPlan>[] = [];
    const ownedProviders: NonNullable<ModuleContribution["ownedProviders"]>[number][] = [];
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
      const token = createToken<RpcServerPlan>(`rpc/${options.namespace}`);
      plans.push(plan);
      bindings.push(token);
      ownedProviders.push({
        owner: use.owner,
        provider: {
          token,
          inject: plan.inject ?? [],
          useFactory: (...dependencies: never[]): RpcServerPlan => ({
            schema: plan.schema,
            start: (bus) => plan.start(bus, ...dependencies),
          }),
        },
      });
    }
    return {
      provide: [
        { token: plansToken, useValue: plans },
        { token: bindingsToken, useValue: bindings },
      ],
      ownedProviders,
      grants: bindings.map((token) => ({ owner: RpcModule, token })),
    };
  }

  static getSchemas<M extends ModuleClass>(root: M, ...configuration: ModuleOptions<M>) {
    const definition = createModuleRuntime().composer.compose(root, metadata.fork(), configuration);
    const provider = definition.providers.find(
      ({ provider }) => provider.token === plansToken,
    )?.provider;
    return provider?.useValue === undefined
      ? []
      : (provider.useValue as readonly RpcServerPlan[]).map((plan) => plan.schema);
  }

  onStartupStart(context: ApplicationHookContext) {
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
