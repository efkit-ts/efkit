import type { Class, ServiceClass } from "@efkit/core/contracts";
import type { EventHandler } from "@efkit/events";
import type { GrpcMessage, GrpcMessageData } from "@efkit/rpc-grpc";
import { metadata } from "@efkit/core/extension";
import { defineMessage, grpcDeclarations } from "@efkit/rpc-grpc";
import { BaseResponse } from "../../payload/base-response.js";

/** `@Response(Message)` — declares the proto output type; the transport encodes the handler result. */
export function Response<const M extends GrpcMessage>(message: M) {
  const definition = defineMessage(message);
  const declareBase = BaseResponse(definition);
  const declare = (target: Class): void => {
    declareBase(target);
    metadata.set(grpcDeclarations.response, target, definition);
  };
  return declare as unknown as (
    target: ServiceClass<EventHandler<never, GrpcMessageData<M>>>,
  ) => void;
}
