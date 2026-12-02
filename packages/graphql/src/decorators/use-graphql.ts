import type { UseRpcOptions } from "@effex/rpc";
import { UseRpc } from "@effex/rpc";

/** Register GraphQL handlers with the selected RPC adapter and lifecycle. */
export function UseGraphql(options: UseRpcOptions) {
  return UseRpc(options);
}
