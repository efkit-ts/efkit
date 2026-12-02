import type { Class, ServiceClass } from "@effex/core/contracts";
import type { EventHandler, HandlerClass } from "@effex/events";
import type { GrpcEventContext, GrpcMessage } from "@effex/rpc-grpc";
import { applyDecorators, metadata } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import {
  GrpcMiddlewareId,
  GrpcPayloadMiddleware,
  defineMessage,
  grpcDeclarations,
} from "@effex/rpc-grpc";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload(Message)` — the transport decodes the wire bytes and parses them into `context.payload`. */
export function Payload<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  const decorate = applyDecorators(
    BasePayload(message),
    UseMiddleware(GrpcPayloadMiddleware, undefined, { id: GrpcMiddlewareId.payload }),
    (target: Class) => {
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
