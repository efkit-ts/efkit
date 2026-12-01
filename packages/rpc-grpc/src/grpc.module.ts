import type {
  ConfiguredModule,
  ModuleClass,
  ModuleFactoryArguments,
  ModuleFactoryInject,
  ModuleOptions,
  Token,
} from "@effex/core/contracts";
import { Module } from "@effex/core";
import { metadata } from "@effex/core/extension";
import { inspectModuleGraph } from "@effex/core/runtime";
import { EventModule } from "@effex/events";
import { RpcModule, UseRpc } from "@effex/rpc";
import type { GrpcProtoFile, UseGrpcOptions } from "./types/grpc.js";
import { compilePlan } from "./protobuf/compile-plan.js";
import { grpcServer } from "./services/grpc-definition.js";

@Module({ deps: [EventModule] })
@UseRpc({ namespace: "grpc", server: grpcServer(), handlers: [] })
export class GrpcModule {
  static configure<const Deps extends readonly Token[] = []>(
    factory: (...dependencies: ModuleFactoryArguments<Deps>) => UseGrpcOptions,
    ...[inject]: ModuleFactoryInject<Deps>
  ): ConfiguredModule<typeof GrpcModule, UseGrpcOptions> {
    return {
      module: GrpcModule,
      factory: factory as (...values: never[]) => UseGrpcOptions,
      ...(inject ? { inject } : {}),
    };
  }

  static getProtoFiles<M extends ModuleClass>(
    root: M,
    ...configuration: ModuleOptions<M>
  ): readonly GrpcProtoFile[] {
    const graph = inspectModuleGraph(root, metadata.fork(), configuration);
    if (!graph.modules.includes(GrpcModule)) {
      const schemas = RpcModule.getSchemas(root, ...configuration);
      const files = schemas.flatMap((schema) =>
        schema.protocol === "grpc" ? (schema.protoFiles as readonly GrpcProtoFile[]) : [],
      );
      if (!files.length) {
        throw new Error(`${root.name} has no gRPC module`);
      }
      return files;
    }
    return compilePlan(graph, GrpcModule).protoFiles;
  }
}
