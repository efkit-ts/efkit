import type { DIContainer, ModuleClass } from "@efkit/core/contracts";
import type { UiClass } from "../types/ui.js";
import type {
  UiLayoutDefinition,
  UiMounted,
  UiPageDefinition,
  UiSlotDefinition,
} from "../types/ui.js";
import type { UiPlan } from "./ui-server.js";

/** A slot as its host renders it, with the view of the module that mounts it. */
export interface CompiledSlot {
  readonly module: UiClass;
  readonly definition: UiSlotDefinition & UiMounted;
  readonly view: DIContainer;
}

/** A layout of a page's chain, with its module's view and its slots. */
export interface CompiledLayout {
  readonly module: UiClass;
  readonly definition: UiLayoutDefinition & UiMounted;
  readonly view: DIContainer;
  readonly slots: readonly CompiledSlot[];
}

/** A page: its chain outermost first, its own slots, its module's view. */
export interface CompiledPage {
  readonly module: UiClass;
  readonly definition: UiPageDefinition & UiMounted;
  readonly view: DIContainer;
  readonly slots: readonly CompiledSlot[];
  readonly layouts: readonly CompiledLayout[];
  /** The page behind this slot page; absent for a regular page, and for a slot page with none. */
  readonly background?: CompiledPage;
  /** The layout that renders this slot page; absent for a regular page, and when `background` does. */
  readonly ownerLayout?: CompiledLayout;
}

/** The `@Slot` handlers a host lists; a name no `@Slot` has is a slot page's. */
function compileSlots(
  names: readonly string[] | undefined,
  definitions: UiPlan["slots"],
  viewOf: (owner: ModuleClass) => DIContainer,
): CompiledSlot[] {
  const compiled: CompiledSlot[] = [];
  for (const name of names ?? []) {
    const definition = definitions.get(name);
    if (definition) {
      compiled.push({ module: definition.module, definition, view: viewOf(definition.owner) });
    }
  }
  return compiled;
}

/** Everything compiled at startup: every page, and every layout by handler class. */
export interface CompiledUi {
  readonly pages: ReadonlyMap<UiClass, CompiledPage>;
  readonly layouts: ReadonlyMap<UiClass, CompiledLayout>;
}

/**
 * Pairs every page, layout and slot with the view of the module that mounts it, once, at startup:
 * what its component runs in. A request then only reads.
 */
export function compileUi(plan: UiPlan, viewOf: (owner: ModuleClass) => DIContainer): CompiledUi {
  const layouts = new Map<UiClass, CompiledLayout>();
  for (const [module, definition] of plan.layouts) {
    layouts.set(module, {
      module,
      definition,
      view: viewOf(definition.owner),
      slots: compileSlots(definition.slots, plan.slots, viewOf),
    });
  }
  const pages = new Map<UiClass, CompiledPage>();
  for (const { page } of plan.routes) {
    const definition = plan.pages.get(page)!;
    pages.set(page, {
      module: page,
      definition,
      view: viewOf(definition.owner),
      slots: compileSlots(definition.slots, plan.slots, viewOf),
      layouts: (plan.chains.get(page) ?? []).map((layout) => layouts.get(layout)!),
    });
  }
  // What a slot page renders in is itself compiled, so the links are made once every page exists.
  for (const [page, compiled] of pages) {
    const host = plan.hosts.get(page);
    if (host) {
      Object.assign(compiled, {
        ...(host.background ? { background: pages.get(host.background)! } : {}),
        ...(host.owner.kind === "layout" ? { ownerLayout: layouts.get(host.owner.module)! } : {}),
      });
    }
  }
  return { pages, layouts };
}
