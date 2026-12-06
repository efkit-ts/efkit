import { On } from "@efkit/events";
import type { GrpcMethod } from "../types/grpc.js";
import { isProtoIdentifier } from "../protobuf/identifier.js";

/** Declare the `<package>:<service>.<rpc>` event; the adapter derives the proto path from it. */
export function Unary(method: GrpcMethod) {
  if (
    typeof method.service !== "string" ||
    !method.service.split(".").every(isProtoIdentifier) ||
    !isProtoIdentifier(method.rpc) ||
    (method.unary !== undefined && method.unary !== true)
  ) {
    throw new TypeError("Invalid unary gRPC method: expected a protobuf service and RPC name");
  }
  // A service without a package keeps `<service>.<rpc>`.
  const separator = method.service.lastIndexOf(".");
  const pkg = separator === -1 ? "" : `${method.service.slice(0, separator)}:`;
  const svc = separator === -1 ? method.service : method.service.slice(separator + 1);
  return On(`${pkg}${svc}.${method.rpc}`);
}
