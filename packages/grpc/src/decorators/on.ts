import { On as OnEvent } from "@effex/events";
import { metadata } from "@effex/core/extension";
import { grpcDeclarations } from "../metadata/declarations.js";
import { isProtoIdentifier } from "../protobuf/identifier.js";
import type { GrpcMethod } from "../types/grpc.js";
import type { HandlerClass } from "@effex/events";

export function On(method: GrpcMethod): (handler: HandlerClass) => void {
  if (
    typeof method.service !== "string" ||
    !method.service.split(".").every(isProtoIdentifier) ||
    !isProtoIdentifier(method.rpc) ||
    (method.unary !== undefined && method.unary !== true) ||
    (method.doc !== undefined && typeof method.doc !== "string")
  ) {
    throw new TypeError("Invalid unary gRPC method: expected a protobuf service and RPC name");
  }
  const event = Symbol(`grpc:/${method.service}/${method.rpc}`);
  const declare = OnEvent(event);
  const binding = Object.freeze({ method: Object.freeze({ ...method }), event });
  return (target) => {
    declare(target);
    metadata.set(grpcDeclarations.method, target, binding);
  };
}
