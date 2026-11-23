import { declareTransportEvent } from "@effex/events";
import { metadata } from "@effex/core/extension";
import { grpcDeclarations } from "../metadata/declarations.js";
import { isProtoIdentifier } from "../protobuf/identifier.js";
import type { GrpcMethod } from "../types/grpc.js";
import type { HandlerClass } from "@effex/events";

export function Unary(method: GrpcMethod): (handler: HandlerClass) => void {
  if (
    typeof method.service !== "string" ||
    !method.service.split(".").every(isProtoIdentifier) ||
    !isProtoIdentifier(method.rpc) ||
    (method.unary !== undefined && method.unary !== true) ||
    (method.doc !== undefined && typeof method.doc !== "string")
  ) {
    throw new TypeError("Invalid unary gRPC method: expected a protobuf service and RPC name");
  }
  // Identity is `${package}:${service}.${rpc}`; a service without a package
  // keeps `${service}.${rpc}`.
  const separator = method.service.lastIndexOf(".");
  const pkg = separator === -1 ? "" : `${method.service.slice(0, separator)}:`;
  const svc = separator === -1 ? method.service : method.service.slice(separator + 1);
  const event = Symbol(`${pkg}${svc}.${method.rpc}`);
  const declare = declareTransportEvent(event);
  const binding = Object.freeze({ method: Object.freeze({ ...method }), event });
  return (target) => {
    declare(target);
    metadata.set(grpcDeclarations.method, target, binding);
  };
}
