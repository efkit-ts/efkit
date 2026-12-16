import type {
  UiLayoutDefinition,
  UiPageDefinition,
  UiRouteSource,
  UiSlotDefinition,
  UiSlotHost,
} from "../types/ui.js";

type ModuleClass = UiRouteSource["page"];

interface Mounted {
  readonly pages: ReadonlyMap<ModuleClass, UiPageDefinition>;
  readonly layouts: ReadonlyMap<ModuleClass, UiLayoutDefinition>;
  readonly slots: ReadonlyMap<string, UiSlotDefinition>;
  readonly chains: ReadonlyMap<ModuleClass, readonly ModuleClass[]>;
  readonly hosts: ReadonlyMap<ModuleClass, UiSlotHost>;
}

/**
 * Checks, at startup, that every name a page or layout lists is provided by a `@Slot` or by a
 * slot page it could own, that no slot page takes the name of a `@Slot`, and that no two of the
 * components that render together list the same `@Slot`, whose data travels under its name.
 */
export function checkSlots({ pages, layouts, slots, chains, hosts }: Mounted): void {
  const provided = new Map<ModuleClass, Set<string>>();
  for (const [module, definition] of pages) {
    const name = definition.asSlot;
    if (name === undefined) {
      continue;
    }
    if (slots.has(name)) {
      throw new Error(`${module.name} is the slot "${name}", which is also a @Slot`);
    }
    // Every page or layout that lists the name can own it for some route, the nearest renders it.
    const background = hosts.get(module)?.background;
    for (const candidate of [...(background ? [background] : []), ...(chains.get(module) ?? [])]) {
      const names = (pages.get(candidate) ?? layouts.get(candidate))?.slots;
      if (names?.includes(name)) {
        provided.set(candidate, (provided.get(candidate) ?? new Set()).add(name));
      }
    }
  }
  const check = (module: ModuleClass, names: readonly string[] | undefined) => {
    for (const name of names ?? []) {
      if (!slots.has(name) && !provided.get(module)?.has(name)) {
        throw new Error(`${module.name} lists the slot "${name}", which nothing provides`);
      }
    }
  };
  for (const [module, definition] of pages) {
    check(module, definition.slots);
  }
  for (const [module, definition] of layouts) {
    check(module, definition.slots);
  }
  for (const [module, definition] of pages) {
    const background = hosts.get(module)?.background;
    const together = [...(chains.get(module) ?? []), module, ...(background ? [background] : [])];
    const seen = new Map<string, ModuleClass>();
    for (const owner of together) {
      for (const name of (pages.get(owner) ?? layouts.get(owner))?.slots ?? []) {
        const other = seen.get(name);
        if (other && slots.has(name)) {
          throw new Error(
            `${other.name} and ${owner.name} both list the slot "${name}" on ${definition.path}`,
          );
        }
        seen.set(name, owner);
      }
    }
  }
}
