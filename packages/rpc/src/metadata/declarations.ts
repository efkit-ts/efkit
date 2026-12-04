import type { Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import { createToken } from "@efkit/core/extension";
import type { RpcAdapter, RpcAdapterDefinition } from "../types/rpc.js";

/** What `UseRpc` declares on a module: its handlers and adapter definition. */
export interface RpcDeclaration {
  readonly adapter: Token<RpcAdapter>;
  readonly handlers: readonly HandlerClass[];
  readonly definition?: RpcAdapterDefinition;
}

export const rpcDeclarations = createToken<readonly RpcDeclaration[]>("rpc/declarations");
