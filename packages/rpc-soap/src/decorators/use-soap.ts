import type { RpcShorthandOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";
import type { SoapServerOptions } from "../services/soap-server.js";
import { soapServer } from "../services/soap-server.js";

export type UseSoapOptions = SoapServerOptions & RpcShorthandOptions;

/** `UseRpc({ adapter: soapServer(server), handlers, ... })`: the server options and the handlers in one. */
export function UseSoap({
  handlers,
  errorHandlers,
  defaultErrorHandler,
  middleware,
  ...server
}: UseSoapOptions) {
  return UseRpc({
    adapter: soapServer(server),
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    ...(middleware !== undefined && { middleware }),
  });
}
