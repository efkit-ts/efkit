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
 * slot page it owns, that no slot page takes the name of a `@Slot`, and that no two of the
 * components that render together list the same name.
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
    const owner = hosts.get(module)!.owner.module;
    provided.set(owner, (provided.get(owner) ?? new Set()).add(name));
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
  // A slot's data travels under its name, so a name is listed once by what renders together.
  for (const [module, definition] of pages) {
    const together = [
      ...(chains.get(module) ?? []).map((layout) => [layout, layouts.get(layout)?.slots] as const),
      [module, definition.slots] as const,
      ...(hosts.get(module)?.background
        ? [
            [
              hosts.get(module)!.background!,
              pages.get(hosts.get(module)!.background!)?.slots,
            ] as const,
          ]
        : []),
    ];
    const seen = new Map<string, ModuleClass>();
    for (const [owner, names] of together) {
      for (const name of names ?? []) {
        const other = seen.get(name);
        if (other) {
          throw new Error(
            `${other.name} and ${owner.name} both list the slot "${name}" on ${definition.path}`,
          );
        }
        seen.set(name, owner);
      }
    }
  }
}
