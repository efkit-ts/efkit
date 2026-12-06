import { createToken } from "@efkit/core/extension";
import type { GrpcMessage } from "../types/message.js";

export const grpcDeclarations = Object.freeze({
  payload: createToken<GrpcMessage>("grpc/payload"),
  response: createToken<GrpcMessage>("grpc/response"),
  /** Set by `@Stream`: the request carries several messages and the method returns one response. */
  stream: createToken<true>("grpc/stream"),
});
