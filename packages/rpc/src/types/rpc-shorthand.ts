import type { ErrorHandlerOptions, HandlerClass, MiddlewareEntry } from "@effex/events";

/** What a protocol shorthand (`UseGrpc`, `UseTrpc`, `UseSoap`) adds to the server's own options. */
export interface RpcShorthandOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  readonly middleware?: readonly MiddlewareEntry[];
}
