import type { Token } from "@efkit/core/contracts";
import type { LazyOptions } from "@efkit/core/extension";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import { createToken } from "@efkit/core/extension";
import { serverProvider } from "@efkit/rpc";
import { Server } from "@grpc/grpc-js";
import type { GrpcAdapterOptions } from "./grpc-adapter.js";
import { compilePlan } from "../protobuf/compile-plan.js";
import { GrpcAdapter } from "./grpc-adapter.js";

export interface GrpcServerOptions extends GrpcAdapterOptions {
  /** A native server to serve on, or a token for one. Without it the adapter creates its own. */
  readonly connection?: Server | Token<Server>;
}

/**
 * A gRPC adapter from its options: the value, or a generator that reads what it needs. `token`
 * names it for injection; one is generated when omitted.
 */
export function grpcServer(
  options: LazyOptions<GrpcServerOptions>,
  token: Token<GrpcAdapter> = createToken<GrpcAdapter>("rpc/grpc"),
): RpcAdapterDefinition<GrpcAdapter> {
  return {
    token,
    protocol: "grpc",
    generator: Object.freeze({ compile: compilePlan }),
    provider: serverProvider(token, options, {
      name: "grpcServer",
      required: false,
      accepts: (value): value is Server => value instanceof Server,
      make: (adapter, server) => new GrpcAdapter(adapter, server),
    }),
  };
}
