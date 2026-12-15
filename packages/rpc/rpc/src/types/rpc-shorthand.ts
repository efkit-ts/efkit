import type { ErrorHandlerOptions, HandlerClass, MiddlewareEntry } from "@efkit/events";

/** The static part of a protocol shorthand (`UseGrpc`, `UseTrpc`, `UseJsonRpc`): its handlers and their policy. */
export interface RpcShorthandOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
  readonly middleware?: readonly MiddlewareEntry[];
}
