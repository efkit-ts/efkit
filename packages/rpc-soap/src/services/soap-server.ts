import type { Token } from "@effex/core/contracts";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { Context, Effect } from "effect";
import { Server } from "node:http";
import { SoapAdapter } from "./soap-adapter.js";

export interface SoapServerOptions {
  readonly connection: Server | Token<Server>;
  readonly path: string;
  readonly wsdl: string;
  readonly port?: number;
}

/** A SOAP adapter. `token` names it for injection; one is generated when omitted. */
export function soapServer(
  options: SoapServerOptions,
  token: Token<SoapAdapter> = createToken<SoapAdapter>("rpc/soap"),
): RpcAdapterDefinition<SoapAdapter> {
  const { connection, ...adapter } = options;
  const injected =
    typeof connection === "symbol" || typeof connection === "function" || Context.isKey(connection);
  if (
    (!injected && !(connection instanceof Server)) ||
    !adapter.path?.startsWith("/") ||
    typeof adapter.wsdl !== "string" ||
    !adapter.wsdl.includes("definitions")
  ) {
    throw new TypeError("soapServer requires an HTTP Server, path and WSDL");
  }
  return {
    token,
    provider: {
      token,
      inject: injected ? [connection] : [],
      useEffect: (resolved: Server) => {
        const server = injected ? resolved : connection;
        return server instanceof Server
          ? Effect.succeed(new SoapAdapter(server, adapter))
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("SOAP connection must resolve to an HTTP Server"));
      },
    },
    describe: () => ({ protocol: "soap", wsdl: adapter.wsdl }),
  };
}
