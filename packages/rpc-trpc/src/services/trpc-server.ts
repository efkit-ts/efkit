import type { Token } from "@effex/core/contracts";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { Context, Effect } from "effect";
import { Server } from "node:http";
import { TrpcAdapter } from "./trpc-adapter.js";
import { trpcMethods } from "./trpc-methods.js";
import { trpcOpenApi } from "./trpc-openapi.js";

export interface TrpcServerOptions {
  readonly connection: Server | Token<Server>;
  readonly port?: number;
  readonly basePath?: string;
}

/** A tRPC adapter. `token` names it for injection; one is generated when omitted. */
export function trpcServer(
  options: TrpcServerOptions,
  token: Token<TrpcAdapter> = createToken<TrpcAdapter>("rpc/trpc"),
): RpcAdapterDefinition<TrpcAdapter> {
  const { connection, ...adapter } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (!injected && !(connection instanceof Server)) {
    throw new TypeError("trpcServer requires an HTTP Server instance or injection token");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (resolved: Server) => {
        const server = injected ? resolved : connection;
        return server instanceof Server
          ? Effect.succeed(new TrpcAdapter(server, adapter))
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("tRPC connection must resolve to an HTTP Server"));
      },
    },
    describe: (registrations, metadata) =>
      trpcOpenApi(trpcMethods(registrations, metadata), adapter.basePath),
  };
}
