import { createToken } from "@efkit/core/extension";

export const grpcDeclarations = Object.freeze({
  /** Set by `@Stream`: the request carries several messages and the method returns one response. */
  stream: createToken<true>("grpc/stream"),
});
