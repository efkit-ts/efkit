import type { EventLifecycle, HandlerClass } from "@effex/events";
import { applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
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
  return UseMiddleware(GrpcPayloadMiddleware.forLifecycle(lifecycle), undefined, {
    id: GrpcMiddlewareId.payload,
    replace: true,
  });
}
