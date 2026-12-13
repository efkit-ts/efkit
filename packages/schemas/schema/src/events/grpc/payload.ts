import type { ServiceClass } from "@efkit/core/contracts";
import type { EventHandler, HandlerClass } from "@efkit/events";
import type { GrpcEventContext, GrpcMessage, GrpcStreamContext } from "@efkit/rpc-grpc";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { GrpcMiddlewareId, GrpcPayloadMiddleware, defineMessage } from "@efkit/rpc-grpc";
import { BasePayload } from "../../payload/base-payload.js";

/** The context a gRPC handler declares: one decoded message, or the stream of a client-streaming method. */
export type GrpcPayloadContext<M extends GrpcMessage> = GrpcEventContext<M> | GrpcStreamContext<M>;

/** `@Payload(Message)` — the transport decodes the wire bytes and parses them into `context.payload`. */
export function Payload<const M extends GrpcMessage>(message: M) {
  const decorate = applyDecorators(
    BasePayload(defineMessage(message)),
    UseMiddleware(GrpcPayloadMiddleware, undefined, { id: GrpcMiddlewareId.payload }),
  );
  return <C extends GrpcPayloadContext<M>>(
    target: HandlerClass & {
      readonly prototype: { readonly handle: (context: C) => unknown };
    },
  ): void => {
    decorate(target as ServiceClass<EventHandler>);
  };
}
