import { UseLayer, UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import type { RpcAdapterDefinition, UseRpcOptions } from "../types/rpc.js";
import { RpcLifecycle } from "../events/lifecycle.js";
import { rpcDeclarations } from "../metadata/declarations.js";
import { RpcModule } from "../rpc.module.js";

function isDefinition(adapter: unknown): adapter is RpcAdapterDefinition {
  return (
    typeof adapter === "object" && adapter !== null && "provider" in adapter && "token" in adapter
  );
}

/**
 * Serves handlers over a protocol. `adapter` is a token the module provides, or the definition a
 * protocol returns (`grpcServer()`, `trpcServer()`, `soapServer()`), whose provider is registered
 * here. Modules that select the same adapter token share one listener: provide the adapter in a
 * module they all import (`UseRpc({ adapter: definition, handlers: [] })` does it) and select its token.
 */
export function UseRpc(options: UseRpcOptions) {
  if (!options || !options.adapter || !Array.isArray(options.handlers)) {
    throw new TypeError("UseRpc requires an adapter and handlers");
  }
  const { adapter, handlers, errorHandlers, defaultErrorHandler, middleware } = options;
  const definition = isDefinition(adapter) ? adapter : undefined;
  const events = {
    handlers,
    lifecycle: RpcLifecycle,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    ...(middleware !== undefined && { middleware }),
  };
  return applyDecorators(
    (target) => {
      metadata.add(rpcDeclarations, target, {
        adapter: isDefinition(adapter) ? adapter.token : adapter,
        handlers,
        ...(definition && { definition }),
      });
    },
    ...(definition ? [UseLayer(definition.provider)] : []),
    UseModule(
      RpcModule.configure(() => ({
        adapter: isDefinition(adapter) ? adapter.token : adapter,
        handlers,
      })),
    ),
    UseModule(
      EventModule.configure(() => events),
      { shared: true },
    ),
  );
}
