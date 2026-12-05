import type { ModuleClass } from "@efkit/core/contracts";
import type { RpcShorthandOptions } from "@efkit/rpc";
import { createDecorator } from "@efkit/core/extension";
import { UseRpc } from "@efkit/rpc";
import type { TrpcServerOptions } from "../services/trpc-server.js";
import { trpcServer } from "../services/trpc-server.js";

const decorator = createDecorator<TrpcServerOptions, RpcShorthandOptions>({
  name: "UseTrpc",
  input: "statics-first",
  defaults: {},
  decorate: (options, { handlers, errorHandlers, middleware }) => {
    const { known } = options;
    if (!known) {
      throw new TypeError(
        "UseTrpc server options must be a value: basePath mounts HTTP routes when the module is declared",
      );
    }
    return [
      UseRpc({
        adapter: trpcServer(known.value),
        handlers,
        ...(errorHandlers !== undefined && { errorHandlers }),
        ...(middleware !== undefined && { middleware }),
      }),
    ];
  },
});

/**
 * `UseRpc({ adapter: trpcServer({ basePath? }), handlers, ... })`. `basePath` mounts HTTP routes
 * when the module is declared, so it is a value.
 */
export const UseTrpc: (
  statics: RpcShorthandOptions,
  options?: TrpcServerOptions,
) => (target: ModuleClass) => void = decorator;
