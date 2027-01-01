import type { UiLayoutDefinition, UiPageDefinition, UiSlotHost } from "../types/ui.js";

type UiClass = UiSlotHost["owner"]["module"];

/**
 * What renders the slot `name` over `behind`: that page when it lists the name, else the innermost
 * layout of `chain` that does; nothing when none of them lists it.
 */
export function slotOwner(
  pages: ReadonlyMap<UiClass, UiPageDefinition>,
  layouts: ReadonlyMap<UiClass, UiLayoutDefinition>,
  name: string,
  behind: UiClass | undefined,
  chain: readonly UiClass[],
): UiSlotHost["owner"] | undefined {
  if (behind && pages.get(behind)?.slots?.includes(name)) {
    return { kind: "page", module: behind };
  }
  const layout = chain.findLast((module) => layouts.get(module)?.slots?.includes(name));
  return layout ? { kind: "layout", module: layout } : undefined;
}
