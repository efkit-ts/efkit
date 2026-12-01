import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { serverProvider } from "@effex/rpc";
import { Server } from "node:http";
import { TrpcAdapter } from "./trpc-adapter.js";
import { trpcMethods } from "./trpc-methods.js";
import { trpcOpenApi } from "./trpc-openapi.js";

/** What the adapter needs at runtime, and so may come from injected dependencies. */
export interface TrpcConnectionOptions {
  readonly connection: Server | Token<Server>;
  readonly port?: number;
}

/** `basePath` describes the served document, so it is given directly. */
export type TrpcServerOptions<Deps extends readonly Token[] = readonly Token[]> = {
  readonly basePath?: string;
} & LazyOptions<TrpcConnectionOptions, Deps>;

/** A tRPC adapter. `token` names it for injection; one is generated when omitted. */
export function trpcServer<const Deps extends readonly Token[] = []>(
  options: TrpcServerOptions<Deps>,
  token: Token<TrpcAdapter> = createToken<TrpcAdapter>("rpc/trpc"),
): RpcAdapterDefinition<TrpcAdapter> {
  const { basePath } = options;
  return {
    token,
    provider: serverProvider(token, options, {
      name: "trpcServer",
      required: true,
      accepts: (value): value is Server => value instanceof Server,
      make: (adapter, server) =>
        new TrpcAdapter(server!, { ...adapter, ...(basePath !== undefined && { basePath }) }),
    }),
    describe: (registrations, metadata) =>
      trpcOpenApi(trpcMethods(registrations, metadata), basePath),
  };
}
