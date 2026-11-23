import { SetMetadata, applyDecorators } from "@effex/core/extension";
import { On } from "@effex/events";
import { grpcDeclarations } from "../metadata/declarations.js";
import { isProtoIdentifier } from "../protobuf/identifier.js";
import type { GrpcMethod } from "../types/grpc.js";

/** Declare the `<package>:<service>.<rpc>` event; the adapter derives the proto path from it. */
export function Unary(method: GrpcMethod) {
  if (
    typeof method.service !== "string" ||
    !method.service.split(".").every(isProtoIdentifier) ||
    !isProtoIdentifier(method.rpc) ||
    (method.unary !== undefined && method.unary !== true) ||
    (method.doc !== undefined && typeof method.doc !== "string")
  ) {
    throw new TypeError("Invalid unary gRPC method: expected a protobuf service and RPC name");
  }
  // A service without a package keeps `<service>.<rpc>`.
  const separator = method.service.lastIndexOf(".");
  const pkg = separator === -1 ? "" : `${method.service.slice(0, separator)}:`;
  const svc = separator === -1 ? method.service : method.service.slice(separator + 1);
  return applyDecorators(
    On(`${pkg}${svc}.${method.rpc}`),
    ...(method.doc === undefined ? [] : [SetMetadata(grpcDeclarations.doc, method.doc)]),
  );
}
