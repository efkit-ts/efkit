import type { Token } from "@effex/core/contracts";
import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
import type { TrpcServerOptions } from "../services/trpc-server.js";
import { trpcServer } from "../services/trpc-server.js";

export type UseTrpcOptions<Deps extends readonly Token[] = readonly Token[]> =
  TrpcServerOptions<Deps> & RpcShorthandOptions;

/** `UseRpc({ adapter: trpcServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseTrpc<const Deps extends readonly Token[] = []>({
  handlers,
  errorHandlers,
  middleware,
  ...server
}: UseTrpcOptions<Deps>) {
  return UseRpc({
    adapter: trpcServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(middleware !== undefined && { middleware }),
  });
}
