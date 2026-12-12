import type { ServiceClass } from "@efkit/core/contracts";
import type { EventHandler } from "@efkit/events";
import type { GrpcMessage, GrpcMessageData } from "@efkit/rpc-grpc";
import { defineMessage } from "@efkit/rpc-grpc";
import { BaseResponse } from "../../payload/base-response.js";

/** `@Response(Message)` — declares the proto output type; the transport encodes the handler result. */
export function Response<const M extends GrpcMessage>(message: M) {
  const declare = BaseResponse({ model: defineMessage(message) });
  return declare as unknown as (
    target: ServiceClass<EventHandler<never, GrpcMessageData<M>>>,
  ) => void;
}
