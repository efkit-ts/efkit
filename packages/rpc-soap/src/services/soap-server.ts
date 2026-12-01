import type { Token } from "@effex/core/contracts";
import type { LazyOptions } from "@effex/core/extension";
import type { RpcAdapterDefinition } from "@effex/rpc";
import { createToken } from "@effex/core/extension";
import { serverProvider } from "@effex/rpc";
import { Server } from "node:http";
import { SoapAdapter } from "./soap-adapter.js";

/** What the adapter needs at runtime, and so may come from injected dependencies. */
export interface SoapConnectionOptions {
  readonly connection: Server | Token<Server>;
  readonly port?: number;
}

/** `path` and `wsdl` describe the served document, so they are given directly. */
export type SoapServerOptions<Deps extends readonly Token[] = readonly Token[]> = {
  readonly path: string;
  readonly wsdl: string;
} & LazyOptions<SoapConnectionOptions, Deps>;

/** A SOAP adapter. `token` names it for injection; one is generated when omitted. */
export function soapServer<const Deps extends readonly Token[] = []>(
  options: SoapServerOptions<Deps>,
  token: Token<SoapAdapter> = createToken<SoapAdapter>("rpc/soap"),
): RpcAdapterDefinition<SoapAdapter> {
  const { path, wsdl } = options;
  if (!path?.startsWith("/") || typeof wsdl !== "string" || !wsdl.includes("definitions")) {
    throw new TypeError("soapServer requires a path and WSDL");
  }
  return {
    token,
    provider: serverProvider(token, options, {
      name: "soapServer",
      required: true,
      accepts: (value): value is Server => value instanceof Server,
      make: (adapter, server) => new SoapAdapter(server!, { ...adapter, path, wsdl }),
    }),
    describe: () => ({ protocol: "soap", wsdl }),
  };
}
