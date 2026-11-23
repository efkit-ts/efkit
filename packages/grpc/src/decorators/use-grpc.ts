import type { ModuleClass } from "@effex/core/contracts";
import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type { UseGrpcOptions } from "../types/grpc.js";
import { GrpcLifecycle } from "../events/method-lifecycle.js";
import { GrpcModule } from "../grpc.module.js";

export function UseGrpc(options: UseGrpcOptions): (target: ModuleClass) => void {
  if (!Array.isArray(options.handlers)) {
    throw new TypeError("gRPC handlers must be an array");
  }
  return applyDecorators(
    UseModule(GrpcModule, options),
    UseModule(EventModule, { ...options, lifecycle: GrpcLifecycle }, { shared: true }),
  );
}
