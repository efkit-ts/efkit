import type { RpcShorthandOptions } from "@efkit/rpc";
import { createDecorator } from "@efkit/core/extension";
import { UseRpc } from "@efkit/rpc";
import type { GrpcServerOptions } from "../services/grpc-server.js";
import { grpcServer } from "../services/grpc-server.js";

/** `UseRpc({ adapter: grpcServer(options), handlers, ... })`: the handlers, then the server options. */
export const UseGrpc = createDecorator<GrpcServerOptions, RpcShorthandOptions>({
  name: "UseGrpc",
  input: "statics-first",
  decorate: (options, { handlers, errorHandlers, middleware }) => [
    UseRpc({
      adapter: grpcServer(options),
      handlers,
      ...(errorHandlers !== undefined && { errorHandlers }),
      ...(middleware !== undefined && { middleware }),
    }),
  ],
});
