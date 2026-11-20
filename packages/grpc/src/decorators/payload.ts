import { metadata } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { grpcDeclarations } from "../metadata/declarations.js";
import { GrpcPayloadMiddleware } from "../middleware/payload.js";
import { defineMessage } from "../protobuf/define-message.js";
import type { HandlerClass } from "@effex/events";
import type { GrpcMessage } from "../types/message.js";
import type { GrpcEventContext } from "../types/grpc.js";

export function Payload<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  const attach = UseMiddleware(GrpcPayloadMiddleware);
  return (
    target: HandlerClass & {
      readonly prototype: { readonly handle: (context: GrpcEventContext<M>) => unknown };
    },
  ): void => {
    if (metadata.has(grpcDeclarations.payload, target)) {
      throw new Error(`${target.name} already has a gRPC @Payload declaration`);
    }
    metadata.set(grpcDeclarations.payload, target, definition);
    attach(target);
  };
}
