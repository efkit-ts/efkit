import { metadata } from "@effex/core/extension";
import { applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import {
  GrpcMiddlewareId,
  GrpcPayloadMiddleware,
  defineMessage,
  grpcDeclarations,
} from "@effex/grpc";
import { BasePayload } from "../../payload/base-payload.js";
import type { Class, ServiceClass } from "@effex/core/contracts";
import type { EventHandler, HandlerClass } from "@effex/events";
import type { GrpcEventContext, GrpcMessage } from "@effex/grpc";

/** `@Payload(Message)` — the transport decodes the wire bytes and parses them into `context.payload`. */
export function Payload<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  const decorate = applyDecorators(
    UseMiddleware(GrpcPayloadMiddleware, undefined, { id: GrpcMiddlewareId.payload }),
    BasePayload(message),
    (target: Class) => {
      if (metadata.has(grpcDeclarations.payload, target)) {
        throw new Error(`${target.name} already has a gRPC @Payload declaration`);
      }
      metadata.set(grpcDeclarations.payload, target, definition);
    },
  );
  return (
    target: HandlerClass & {
      readonly prototype: {
        readonly handle: (context: GrpcEventContext<M>) => unknown;
      };
    },
  ): void => {
    decorate(target as ServiceClass<EventHandler>);
  };
}
