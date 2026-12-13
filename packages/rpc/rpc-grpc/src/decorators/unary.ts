import type { GrpcMethod } from "../types/grpc.js";
import { declareGrpcMethod } from "./declare-grpc-method.js";
import { isGrpcMethod } from "./is-grpc-method.js";

/** Declare the `<package>:<service>.<rpc>` event of a unary method; the adapter derives the proto path from it. */
export function Unary(method: GrpcMethod) {
  if (!isGrpcMethod(method) || (method.stream !== undefined && method.stream !== false)) {
    throw new TypeError("Invalid unary gRPC method: expected a protobuf service and RPC name");
  }
  return declareGrpcMethod(method);
}
