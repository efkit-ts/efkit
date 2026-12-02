import type { Token } from "@effex/core/contracts";
import type { RpcAdapterDefinition } from "@effex/rpc";
import type { HttpRouter } from "effect/http";
import { createToken } from "@effex/core/extension";
import { UseHttp } from "@effex/http";
import { TrpcAdapter } from "./trpc-adapter.js";
import { trpcHttpHandlers } from "./trpc-http-handlers.js";

/** `basePath` describes the served document, so it is given directly. */
export type TrpcServerOptions = {
  readonly basePath?: string;
};

/** A tRPC adapter. `token` names it for injection; one is generated when omitted. */
export function trpcServer(
  options: TrpcServerOptions = {},
  token: Token<TrpcAdapter> = createToken<TrpcAdapter>("rpc/trpc"),
): RpcAdapterDefinition<TrpcAdapter> {
  const { basePath } = options;
  if ("connection" in options || "port" in options || "useFactory" in options) {
    throw new TypeError("tRPC uses the application's HTTP server, not a separate connection");
  }
  if (basePath !== undefined && (!basePath.startsWith("/") || /[?#\s]/.test(basePath))) {
    throw new TypeError("tRPC basePath must be an absolute path without a query or fragment");
  }
  const prefix = basePath?.replace(/\/+$/, "") ?? "";
  const path = `${prefix}/:procedure` as HttpRouter.PathInput;
  return {
    token,
    protocol: "trpc",
    ...(basePath === undefined ? {} : { settings: { basePath } }),
    provider: { token, useFactory: () => new TrpcAdapter() },
    mount: () => UseHttp({ handlers: trpcHttpHandlers(token, path) }),
  };
}
