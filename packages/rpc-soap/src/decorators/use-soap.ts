import type { Token } from "@effex/core/contracts";
import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
import type { SoapServerOptions } from "../services/soap-server.js";
import { soapServer } from "../services/soap-server.js";

export type UseSoapOptions<Deps extends readonly Token[] = readonly Token[]> =
  SoapServerOptions<Deps> & RpcShorthandOptions;

/** `UseRpc({ adapter: soapServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseSoap<const Deps extends readonly Token[] = []>({
  handlers,
  errorHandlers,
  middleware,
  ...server
}: UseSoapOptions<Deps>) {
  return UseRpc({
    adapter: soapServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(middleware !== undefined && { middleware }),
  });
}
