import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { RpcModule } from "@effex/rpc";
import type { UseGrpcOptions } from "../types/grpc.js";
import { GrpcModule } from "../grpc.module.js";
import { bindGrpcLifecycle } from "../middleware/bind-lifecycle.js";

export function UseGrpc(options: UseGrpcOptions) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("gRPC handlers must be an array");
  }
  const lifecycle = RpcModule.resolveLifecycle(options.lifecycle);
  return applyDecorators(
    UseModule(GrpcModule, options),
    bindGrpcLifecycle(lifecycle, options.handlers),
    UseModule(EventModule, { ...options, lifecycle }, { shared: true }),
  );
}
