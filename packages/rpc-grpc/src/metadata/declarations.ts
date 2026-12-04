import { createToken } from "@efkit/core/extension";
import type { GrpcMessage } from "../types/message.js";

export const grpcDeclarations = Object.freeze({
  doc: createToken<string>("grpc/doc"),
  payload: createToken<GrpcMessage>("grpc/payload"),
  response: createToken<GrpcMessage>("grpc/response"),
});
