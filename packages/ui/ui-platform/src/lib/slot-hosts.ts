import type { UiPageDefinition, UiRouteSource, UiSlotHost } from "../types/ui.js";

type ModuleClass = UiRouteSource["page"];

const segmentsOf = (path: string) => (path === "/" ? [] : path.split("/").slice(1));

/** Whether `host` is a route above `path`: every segment of it, spelled the same, comes first. */
function isPrefix(host: string, path: string): boolean {
  const above = segmentsOf(host);
  const below = segmentsOf(path);
  return above.length < below.length && above.every((segment, index) => segment === below[index]);
}

/**
 * The host of each slot page. It is the nearest page whose route is a prefix of the slot page's,
 * and that page must be a regular one; when no page is a prefix, it is the innermost layout above
 * the slot page's route. Anything else is an error, found at startup.
 */
export function slotHosts(
  pages: ReadonlyMap<ModuleClass, UiPageDefinition>,
  chains: ReadonlyMap<ModuleClass, readonly ModuleClass[]>,
): ReadonlyMap<ModuleClass, UiSlotHost> {
  const hosts = new Map<ModuleClass, UiSlotHost>();
  for (const [module, definition] of pages) {
    if (definition.slot === undefined) {
      continue;
    }
    if (typeof definition.slot !== "string" || definition.slot === "") {
      throw new TypeError(`${module.name}: a slot page's slot must be a non-empty name`);
    }
    let nearest: [ModuleClass, UiPageDefinition] | undefined;
    for (const candidate of pages) {
      if (
        isPrefix(candidate[1].path, definition.path) &&
        (!nearest || segmentsOf(candidate[1].path).length > segmentsOf(nearest[1].path).length)
      ) {
        nearest = candidate;
      }
    }
    if (nearest) {
      const [host, above] = nearest;
      if (above.slot !== undefined) {
        throw new Error(
          `${module.name} is a slot page under ${host.name}, which is a slot page: slot pages do not nest`,
        );
      }
      if (above.path.endsWith("?")) {
        throw new Error(
          `${host.name} hosts ${module.name} but its route ${above.path} ends in an optional param`,
        );
      }
      const hostChain = chains.get(host) ?? [];
      const chain = chains.get(module) ?? [];
      if (hostChain.length !== chain.length || hostChain.some((layout, i) => layout !== chain[i])) {
        throw new Error(`${module.name} and its host ${host.name} must sit under the same layouts`);
      }
      hosts.set(module, { kind: "page", module: host });
      continue;
    }
    const layout = chains.get(module)?.at(-1);
    if (!layout) {
      throw new Error(
        `${module.name} is a slot page but no page or layout is a prefix of ${definition.path}`,
      );
    }
    hosts.set(module, { kind: "layout", module: layout });
  }
  return hosts;
}
