import { createToken } from "@effex/core/extension";
import type { GrpcMethod } from "../types/grpc.js";
import type { GrpcMessage } from "../types/message.js";

export const grpcDeclarations = Object.freeze({
  method: createToken<{ readonly method: GrpcMethod; readonly event: symbol }>("grpc/method"),
  payload: createToken<GrpcMessage>("grpc/payload"),
  response: createToken<GrpcMessage>("grpc/response"),
});
