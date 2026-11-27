import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type { UseRpcOptions } from "../types/rpc.js";
import { RpcModule } from "../rpc.module.js";

export function UseRpc(options: UseRpcOptions) {
  if (
    !options ||
    typeof options.namespace !== "string" ||
    !options.namespace.trim() ||
    !Array.isArray(options.handlers) ||
    typeof options.server?.compile !== "function"
  ) {
    throw new TypeError("UseRpc requires a namespace, server definition and handlers");
  }
  const lifecycle = RpcModule.resolveLifecycle(options.lifecycle);
  return applyDecorators(
    UseModule(RpcModule, { ...options, lifecycle }),
    ...(options.server.decorate ? [options.server.decorate({ ...options, lifecycle })] : []),
    UseModule(
      EventModule,
      {
        handlers: options.handlers,
        lifecycle,
        ...(options.errorHandlers !== undefined && { errorHandlers: options.errorHandlers }),
        ...(options.defaultErrorHandler !== undefined && {
          defaultErrorHandler: options.defaultErrorHandler,
        }),
      },
      { shared: true },
    ),
  );
}
