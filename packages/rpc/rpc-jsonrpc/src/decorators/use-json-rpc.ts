import type { RpcShorthandOptions } from "@efkit/rpc";
import { createDecorator } from "@efkit/core/extension";
import { UseRpc } from "@efkit/rpc";
import type { JsonRpcServerOptions } from "../services/json-rpc-server.js";
import { jsonRpcServer } from "../services/json-rpc-server.js";

/** `UseRpc({ adapter: jsonRpcServer(options), handlers })`: the handlers, then the server options. */
export const UseJsonRpc = createDecorator<JsonRpcServerOptions, RpcShorthandOptions>({
  name: "UseJsonRpc",
  input: "statics-first",
  defaults: {},
  decorate: (options, { handlers, errorHandlers, middleware }) => [
    UseRpc({
      adapter: jsonRpcServer(options),
      handlers,
      ...(errorHandlers !== undefined && { errorHandlers }),
      ...(middleware !== undefined && { middleware }),
    }),
  ],
});
