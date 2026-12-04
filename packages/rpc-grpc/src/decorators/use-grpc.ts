import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { RpcShorthandOptions } from "@efkit/rpc";
import { UseRpc } from "@efkit/rpc";
import type { GrpcServerOptions } from "../services/grpc-server.js";
import { grpcServer } from "../services/grpc-server.js";

export type UseGrpcOptions<Deps extends readonly Token[] = readonly Token[]> = RpcShorthandOptions &
  LazyOptions<GrpcServerOptions, Deps>;

/** `UseRpc({ adapter: grpcServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseGrpc<const Deps extends readonly Token[] = []>({
  handlers,
  errorHandlers,
  middleware,
  ...server
}: UseGrpcOptions<Deps>) {
  return UseRpc({
    adapter: grpcServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(middleware !== undefined && { middleware }),
  });
}
