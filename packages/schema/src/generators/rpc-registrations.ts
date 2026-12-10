import type { ModuleClass, ModuleGraph, Token } from "@efkit/core/contracts";
import type { RpcAdapter, RpcAdapterDefinition, RpcRegistration } from "@efkit/rpc";
import { rpcDeclarations } from "@efkit/rpc";

export function rpcRegistrations(graph: ModuleGraph, selected: ModuleClass | undefined) {
  const definitions = new Map<Token<RpcAdapter>, RpcAdapterDefinition>();
  const registrations = new Map<Token<RpcAdapter>, RpcRegistration[]>();
  for (const owner of graph.modules) {
    for (const { adapter, definition, handlers } of graph.metadata.get(rpcDeclarations, owner) ??
      []) {
      if (definition) {
        definitions.set(adapter, definition);
      }
      const entries = registrations.get(adapter) ?? [];
      entries.push({ owner, handlers });
      registrations.set(adapter, entries);
    }
  }
  return [...definitions].map(([adapter, definition]) => ({
    definition,
    registrations: (registrations.get(adapter) ?? []).filter(
      ({ owner }) => !selected || selected === owner,
    ),
  }));
}
