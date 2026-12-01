import type { EventLifecycle, HandlerClass } from "@effex/events";
import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { RpcLifecycle } from "@effex/rpc";
import { GrpcMiddlewareId } from "./ids.js";
import { GrpcPayloadMiddleware } from "./payload.js";

export function bindGrpcLifecycle(lifecycle: EventLifecycle, handlers: readonly HandlerClass[]) {
  if (handlers.length === 0 || lifecycle === RpcLifecycle) {
    return applyDecorators();
  }
  if (!lifecycle.before.includes("validate")) {
    throw new TypeError("gRPC lifecycle must include validate before the handler");
  }
  return UseModule(
    EventModule.configure(() => ({
      middleware: [
        {
          middleware: GrpcPayloadMiddleware.forLifecycle(lifecycle),
          id: GrpcMiddlewareId.payload,
          replace: true,
        },
      ],
    })),
  );
}
