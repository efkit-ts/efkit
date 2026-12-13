import type { RpcShorthandOptions } from "@efkit/rpc";
import { createDecorator } from "@efkit/core/extension";
import { UseRpc } from "@efkit/rpc";
import type { TrpcServerOptions } from "../services/trpc-server.js";
import { trpcServer } from "../services/trpc-server.js";

/** `UseRpc({ adapter: trpcServer(options), handlers })`: the handlers, then the server options. */
export const UseTrpc = createDecorator<TrpcServerOptions, RpcShorthandOptions>({
  name: "UseTrpc",
  input: "statics-first",
  defaults: {},
  decorate: (options, { handlers, errorHandlers, middleware }) => [
    UseRpc({
      adapter: trpcServer(options),
      handlers,
      ...(errorHandlers !== undefined && { errorHandlers }),
      ...(middleware !== undefined && { middleware }),
    }),
  ],
});
