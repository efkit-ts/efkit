import type { ModuleClass, ModuleGraph } from "../types/core.js";

export function canAccessProvider(
  owner: ModuleClass,
  owners: ReadonlySet<ModuleClass> | undefined,
  graph: ModuleGraph,
  receivers?: ReadonlySet<ModuleClass>,
): boolean {
  if (!owners || receivers?.has(owner)) {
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
