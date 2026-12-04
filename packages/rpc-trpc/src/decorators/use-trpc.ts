import type { RpcShorthandOptions } from "@efkit/rpc";
import { UseRpc } from "@efkit/rpc";
import type { TrpcServerOptions } from "../services/trpc-server.js";
import { trpcServer } from "../services/trpc-server.js";

export type UseTrpcOptions = TrpcServerOptions & RpcShorthandOptions;

/** `UseRpc({ adapter: trpcServer(options), handlers, ... })` with options inline. */
export function UseTrpc({ handlers, errorHandlers, middleware, ...server }: UseTrpcOptions) {
  return UseRpc({
    adapter: trpcServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(middleware !== undefined && { middleware }),
  });
}
