import type { RpcAdapterDefinition, UseRpcOptions } from "@efkit/rpc";
import { UseRpc } from "@efkit/rpc";
import { graphqlSchemaGenerator } from "../services/schema-generator.js";

function isDefinition(adapter: UseRpcOptions["adapter"]): adapter is RpcAdapterDefinition {
  return typeof adapter === "object" && adapter !== null && "provider" in adapter;
}

/** Register GraphQL handlers with the selected RPC adapter and lifecycle. */
export function UseGraphql(options: UseRpcOptions) {
  const { adapter } = options;
  return UseRpc({
    ...options,
    adapter: isDefinition(adapter)
      ? {
          ...adapter,
          generator: graphqlSchemaGenerator,
        }
      : adapter,
  });
}
