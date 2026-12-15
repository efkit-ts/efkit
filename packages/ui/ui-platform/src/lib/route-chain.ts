import type { UiRouteSource } from "../types/ui.js";

type Module = UiRouteSource["page"];

/**
 * A module and each one it nests inside, outermost first; a module that nests in itself is an
 * error.
 */
export function routeChain(
  start: Module,
  parent: (module: Module) => Module | undefined,
): Module[] {
  const chain: Module[] = [];
  for (let module: Module | undefined = start; module; module = parent(module)) {
    if (chain.includes(module)) {
      throw new Error(`Route cycle: ${[...chain, module].map((item) => item.name).join(" -> ")}`);
    }
    chain.unshift(module);
  }
  return chain;
}
