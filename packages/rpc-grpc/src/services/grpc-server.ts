import type { Token } from "@effex/core/contracts";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { Server } from "@grpc/grpc-js";
import { Context, Effect } from "effect";
import type { GrpcProtoFile } from "../types/grpc.js";
import type { GrpcAdapterOptions } from "./grpc-adapter.js";
import { compilePlan } from "../protobuf/compile-plan.js";
import { GrpcAdapter } from "./grpc-adapter.js";

export interface GrpcServerOptions extends GrpcAdapterOptions {
  /** A native server to serve on, or a token for one. Without it the adapter creates its own. */
  readonly connection?: Server | Token<Server>;
}

/** A gRPC adapter. `token` names it for injection; one is generated when omitted. */
export function grpcServer(
  options: GrpcServerOptions,
  token: Token<GrpcAdapter> = createToken<GrpcAdapter>("rpc/grpc"),
): RpcAdapterDefinition<GrpcAdapter> {
  const { connection, ...adapter } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (connection !== undefined && !injected && !(connection instanceof Server)) {
    throw new TypeError("grpcServer connection must be a gRPC Server instance or injection token");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (resolved?: Server) => {
        const server = injected ? resolved : connection;
        return server === undefined || server instanceof Server
          ? Effect.succeed(new GrpcAdapter(adapter, server))
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("grpcServer connection must resolve to a gRPC Server"));
      },
    },
    describe: (registrations, metadata) => ({
      protocol: "grpc",
      protoFiles: compilePlan(registrations, metadata)
        .protoFiles satisfies readonly GrpcProtoFile[],
    }),
  };
}
