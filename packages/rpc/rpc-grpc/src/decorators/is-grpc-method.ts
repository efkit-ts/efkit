import type { GrpcMethod } from "../types/grpc.js";
import { isProtoIdentifier } from "../protobuf/identifier.js";

export function isGrpcMethod(method: GrpcMethod) {
  return (
    typeof method.service === "string" &&
    method.service.split(".").every(isProtoIdentifier) &&
    isProtoIdentifier(method.rpc)
  );
}
