import type {
  ConfigurableModule,
  ModuleClass,
  ModuleContribution,
  ModuleGraph,
  ModuleOptions,
} from "@effex/core/contracts";
import { Module } from "@effex/core";
import { createToken, metadata } from "@effex/core/extension";
import { createModuleRuntime } from "@effex/core/runtime";
import { EventModule } from "@effex/events";
import { RpcModule, UseRpc } from "@effex/rpc";
import type { GrpcProtoFile, UseGrpcOptions } from "./types/grpc.js";
import type { GrpcPlan } from "./types/plan.js";
import { compilePlan } from "./protobuf/compile-plan.js";
import { grpcServer } from "./services/grpc-definition.js";

const planToken = createToken<GrpcPlan>("grpc/plan");

@Module<ConfigurableModule<UseGrpcOptions>>({ deps: [EventModule] })
@UseRpc({ namespace: "grpc", server: grpcServer(), handlers: [] })
export class GrpcModule {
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
      const schemas = RpcModule.getSchemas(root, ...configuration);
      const files = schemas.flatMap((schema) =>
        schema.protocol === "grpc" ? (schema.protoFiles as readonly GrpcProtoFile[]) : [],
      );
      if (!files.length) {
        throw new Error(`${root.name} has no gRPC module`);
      }
      return files;
    }
    return (provider.useValue as GrpcPlan).protoFiles;
  }
}
