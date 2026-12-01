import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { serverProvider } from "@effex/rpc";
import { Server } from "@grpc/grpc-js";
import type { GrpcProtoFile } from "../types/grpc.js";
import type { GrpcAdapterOptions } from "./grpc-adapter.js";
import { compilePlan } from "../protobuf/compile-plan.js";
import { GrpcAdapter } from "./grpc-adapter.js";

export interface GrpcServerOptions extends GrpcAdapterOptions {
  /** A native server to serve on, or a token for one. Without it the adapter creates its own. */
  readonly connection?: Server | Token<Server>;
}

/**
 * A gRPC adapter from its options, or from `{ inject, useFactory }` returning them. `token` names
 * it for injection; one is generated when omitted.
 */
export function grpcServer<const Deps extends readonly Token[] = []>(
  options: LazyOptions<GrpcServerOptions, Deps>,
  token: Token<GrpcAdapter> = createToken<GrpcAdapter>("rpc/grpc"),
): RpcAdapterDefinition<GrpcAdapter> {
  return {
    token,
    provider: serverProvider(token, options, {
      name: "grpcServer",
      required: false,
      accepts: (value): value is Server => value instanceof Server,
      make: (adapter, server) => new GrpcAdapter(adapter, server),
    }),
    describe: (registrations, metadata) => ({
      protocol: "grpc",
      protoFiles: compilePlan(registrations, metadata)
        .protoFiles satisfies readonly GrpcProtoFile[],
    }),
  };
}
