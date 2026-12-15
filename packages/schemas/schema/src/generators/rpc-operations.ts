import type { ModuleGraph } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import { documentation } from "@efkit/core";

/** The `@Operation` of each handler the registrations list. */
export function rpcOperations(graph: ModuleGraph, registrations: readonly RpcRegistration[]) {
  return new Map(
    registrations.flatMap(({ handlers }) =>
      handlers.map(
        (handler) => [handler, graph.metadata.get(documentation.operation, handler)] as const,
      ),
    ),
  );
}
