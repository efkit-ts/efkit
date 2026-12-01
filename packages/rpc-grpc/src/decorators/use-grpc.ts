import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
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
