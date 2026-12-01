import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
import type { TrpcServerOptions } from "../services/trpc-server.js";
import { trpcServer } from "../services/trpc-server.js";

export type UseTrpcOptions = TrpcServerOptions & RpcShorthandOptions;

/** `UseRpc({ adapter: trpcServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseTrpc({
  handlers,
  errorHandlers,
  defaultErrorHandler,
  middleware,
  ...server
}: UseTrpcOptions) {
  return UseRpc({
    adapter: trpcServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    ...(middleware !== undefined && { middleware }),
  });
}
