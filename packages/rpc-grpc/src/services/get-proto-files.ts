import type { ModuleClass, ModuleOptions } from "@effex/core/contracts";
import { RpcModule } from "@effex/rpc";
import type { GrpcProtoFile } from "../types/grpc.js";

/** The `.proto` files the root's gRPC handlers declare, without opening a listener. */
export function getProtoFiles<M extends ModuleClass>(
  root: M,
  ...configuration: ModuleOptions<M>
): readonly GrpcProtoFile[] {
  const files = RpcModule.getSchemas(root, ...configuration).flatMap((schema) =>
    schema.protocol === "grpc" ? (schema["protoFiles"] as readonly GrpcProtoFile[]) : [],
  );
  if (files.length === 0) {
    throw new Error(`${root.name} has no gRPC handlers`);
  }
  return files;
}
