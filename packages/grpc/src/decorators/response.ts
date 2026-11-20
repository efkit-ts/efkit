import { metadata } from "@effex/core/extension";
import { grpcDeclarations } from "../metadata/declarations.js";
import { defineMessage } from "../protobuf/define-message.js";
import type { EventHandler } from "@effex/events";
import type { ServiceClass } from "@effex/core/contracts";
import type { GrpcMessage, GrpcMessageData } from "../types/message.js";

export function Response<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  return (target: ServiceClass<EventHandler<never, GrpcMessageData<M>>>): void => {
    if (metadata.has(grpcDeclarations.response, target)) {
      throw new Error(`${target.name} already has a gRPC @Response declaration`);
    }
    metadata.set(grpcDeclarations.response, target, definition);
  };
}
