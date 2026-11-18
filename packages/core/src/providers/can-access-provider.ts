import type { ModuleClass, ModuleGraph, Token } from "../types/core.js";

export function canAccessProvider(
  owner: ModuleClass,
  token: Token,
  owners: ReadonlySet<ModuleClass> | undefined,
  graph: ModuleGraph,
): boolean {
  if (!owners || graph.grants.get(owner)?.has(token)) {
    return true;
  }
  const visible = graph.visible.get(owner);
  if (!visible) {
    return false;
  }
  if (owners.size <= visible.size) {
    for (const module of owners) {
      if (visible.has(module)) {
        return true;
      }
    }
  } else {
    for (const module of visible) {
      if (owners.has(module)) {
        return true;
      }
    }
  }
  return false;
}
