import { Module } from "@effex/core";
import { BackgroundWork, createToken, metadata } from "@effex/core/extension";
import { createModuleRuntime } from "@effex/core/runtime";
import { EventBus, EventModule } from "@effex/events";
import { Effect } from "effect";
import { compilePlan } from "./protobuf/compile-plan.js";
import { serve } from "./services/serve.js";
import type {
  ApplicationHookContext,
  ConfigurableModule,
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleLifecycle,
  ModuleOptions,
} from "@effex/core/contracts";
import type { GrpcPlan } from "./types/plan.js";
import type { GrpcProtoFile, UseGrpcOptions } from "./types/grpc.js";

const planToken = createToken<GrpcPlan>("grpc/plan");

@Module<ConfigurableModule<UseGrpcOptions>>({ deps: [EventModule] })
export class GrpcModule implements ModuleLifecycle {
  static configure(_options: readonly UseGrpcOptions[], graph: ModuleGraph): ModuleContribution {
    const plan = compilePlan(graph, GrpcModule);
    return { provide: [{ token: planToken, useValue: plan }] };
  }

  static getProtoFiles<M extends ModuleClass>(
    root: M,
    ...configuration: ModuleOptions<M>
  ): readonly GrpcProtoFile[] {
    const definition = createModuleRuntime().composer.compose(root, metadata.fork(), configuration);
    const provider = definition.providers.find(
      ({ provider }) => provider.token === planToken,
    )?.provider;
    if (!provider || provider.useValue === undefined) {
      throw new Error(`${root.name} has no gRPC module`);
    }
    return (provider.useValue as GrpcPlan).protoFiles;
  }

  onStartupStart(context: ApplicationHookContext) {
    const plan = context.get(planToken);
    if (plan.services.size === 0) {
      return Effect.void;
    }
    const bus = context.get(EventBus);
    return Effect.flatMap(BackgroundWork, (background) => background.start(serve(bus, plan)));
  }
}
