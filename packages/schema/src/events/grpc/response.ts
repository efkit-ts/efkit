import type { Class, ServiceClass } from "@effex/core/contracts";
import type { EventHandler } from "@effex/events";
import type { GrpcMessage, GrpcMessageData } from "@effex/rpc-grpc";
import { metadata } from "@effex/core/extension";
import { defineMessage, grpcDeclarations } from "@effex/rpc-grpc";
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
