import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
import type { GrpcServerOptions } from "../services/grpc-server.js";
import { grpcServer } from "../services/grpc-server.js";

export type UseGrpcOptions = GrpcServerOptions & RpcShorthandOptions;

/** `UseRpc({ adapter: grpcServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseGrpc({
  handlers,
  errorHandlers,
  defaultErrorHandler,
  middleware,
  ...server
}: UseGrpcOptions) {
  return UseRpc({
    adapter: grpcServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    ...(middleware !== undefined && { middleware }),
  });
}
