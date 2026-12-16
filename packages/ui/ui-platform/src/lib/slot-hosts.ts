import type {
  UiLayoutDefinition,
  UiPageDefinition,
  UiRouteSource,
  UiSlotHost,
} from "../types/ui.js";

type ModuleClass = UiRouteSource["page"];

const segmentsOf = (path: string) => (path === "/" ? [] : path.split("/").slice(1));

/** Whether `host` is a route above `path`: every segment of it, spelled the same, comes first. */
function isPrefix(host: string, path: string): boolean {
  const above = segmentsOf(host);
  const below = segmentsOf(path);
  return above.length < below.length && above.every((segment, index) => segment === below[index]);
}

/**
 * Where each slot page renders. The page behind it is the nearest regular page whose route is a
 * prefix of its own, if there is one. The owner is the first of that page and the layouts above
 * the slot page, innermost first, that lists the slot's name; none or two of them is an error.
 * All of it is found at startup.
 */
export function slotHosts(
  pages: ReadonlyMap<ModuleClass, UiPageDefinition>,
  layouts: ReadonlyMap<ModuleClass, UiLayoutDefinition>,
  chains: ReadonlyMap<ModuleClass, readonly ModuleClass[]>,
): ReadonlyMap<ModuleClass, UiSlotHost> {
  const hosts = new Map<ModuleClass, UiSlotHost>();
  for (const [module, definition] of pages) {
    const name = definition.asSlot;
    if (name === undefined) {
      continue;
    }
    const chain = chains.get(module) ?? [];
    let background: ModuleClass | undefined;
    let nearest: UiPageDefinition | undefined;
    for (const [candidate, above] of pages) {
      if (
        isPrefix(above.path, definition.path) &&
        (!nearest || segmentsOf(above.path).length > segmentsOf(nearest.path).length)
      ) {
        background = candidate;
        nearest = above;
      }
    }
    if (background && nearest) {
      if (nearest.asSlot !== undefined) {
        throw new Error(
          `${module.name} is a slot page under ${background.name}, which is a slot page: slot pages do not nest`,
        );
      }
      if (nearest.path.endsWith("?")) {
        throw new Error(
          `${background.name} is behind ${module.name} but its route ${nearest.path} ends in an optional param`,
        );
      }
      const behind = chains.get(background) ?? [];
      if (
        behind.length !== chain.length ||
        behind.some((layout, index) => layout !== chain[index])
      ) {
        throw new Error(
          `${module.name} and the page behind it, ${background.name}, must sit under the same layouts`,
        );
      }
    }
    const owners: UiSlotHost["owner"][] = [
      ...(background && nearest?.slots?.includes(name)
        ? [{ kind: "page" as const, module: background }]
        : []),
      ...chain
        .filter((layout) => layouts.get(layout)?.slots?.includes(name))
        .map((layout) => ({ kind: "layout" as const, module: layout })),
    ];
    if (owners.length === 0) {
      throw new Error(
        `${module.name} is the slot "${name}", but no page or layout above ${definition.path} lists it in slots`,
      );
    }
    if (owners.length > 1) {
      throw new Error(
        `${module.name} is the slot "${name}", which ${owners.map((owner) => owner.module.name).join(" and ")} both list`,
      );
    }
    hosts.set(module, { ...(background ? { background } : {}), owner: owners[0]! });
  }
  return hosts;
}
