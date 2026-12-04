import type { UseRpcOptions } from "@efkit/rpc";
import { UseRpc } from "@efkit/rpc";

/** Register GraphQL handlers with the selected RPC adapter and lifecycle. */
export function UseGraphql(options: UseRpcOptions) {
  return UseRpc(options);
}
