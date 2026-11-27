import type { Class, ServiceClass } from "@effex/core/contracts";
import type { EventHandler } from "@effex/events";
import type { GrpcMessage, GrpcMessageData } from "@effex/rpc-grpc";
import { metadata } from "@effex/core/extension";
import { defineMessage, grpcDeclarations } from "@effex/rpc-grpc";

/** `@Response(Message)` — declares the proto output type; the transport encodes the handler result. */
export function Response<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  const declare = (target: Class): void => {
    if (metadata.has(grpcDeclarations.response, target)) {
      throw new Error(`${target.name} already has a gRPC @Response declaration`);
    }
    metadata.set(grpcDeclarations.response, target, definition);
  };
  return declare as unknown as (
    target: ServiceClass<EventHandler<never, GrpcMessageData<M>>>,
  ) => void;
}
