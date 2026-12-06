import { applyDecorators, SetMetadata } from "@efkit/core/extension";
import type { GrpcMethod } from "../types/grpc.js";
import { grpcDeclarations } from "../metadata/declarations.js";
import { declareGrpcMethod } from "./declare-grpc-method.js";
import { isGrpcMethod } from "./is-grpc-method.js";

/** Declare the `<package>:<service>.<rpc>` event of a client-streaming method with one response. */
export function Stream(method: GrpcMethod) {
  if (!isGrpcMethod(method) || method.stream !== true) {
    throw new TypeError(
      "Invalid client-streaming gRPC method: expected a protobuf service, an RPC name and stream: true",
    );
  }
  return applyDecorators(declareGrpcMethod(method), SetMetadata(grpcDeclarations.stream, true));
}
