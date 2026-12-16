import type { DIContainer, ModuleClass } from "@efkit/core/contracts";
import { Effect } from "effect";
import type {
  UiLayoutDefinition,
  UiPageDefinition,
  LayoutModule,
  PageModule,
  UiSlotDefinition,
  SlotModule,
} from "../types/ui.js";
import type { UiPlan } from "./ui-server.js";

/** A slot as its host renders it: resolved once, with its own view. */
export interface CompiledSlot {
  readonly module: ModuleClass;
  readonly definition: UiSlotDefinition;
  readonly instance: SlotModule;
  readonly view: DIContainer;
}

/** A layout of a page's chain, resolved once with its own view and slots. */
export interface CompiledLayout {
  readonly module: ModuleClass;
  readonly definition: UiLayoutDefinition;
  readonly instance: LayoutModule;
  readonly view: DIContainer;
  readonly slots: readonly CompiledSlot[];
}

/** A page, resolved once: its chain outermost first, its own slots, its view. */
export interface CompiledPage {
  readonly module: ModuleClass;
  readonly definition: UiPageDefinition;
  readonly instance: PageModule;
  readonly view: DIContainer;
  readonly slots: readonly CompiledSlot[];
  readonly layouts: readonly CompiledLayout[];
  /** The page behind this slot page; absent for a regular page, and for a slot page with none. */
  readonly background?: CompiledPage;
  /** The layout that renders this slot page; absent for a regular page, and when `background` does. */
  readonly ownerLayout?: CompiledLayout;
}

/** The `@Slot` modules a host lists, resolved once; a name no `@Slot` has is a slot page's. */
function* compileSlots(
  names: readonly string[] | undefined,
  container: DIContainer,
  definitions: ReadonlyMap<string, UiSlotDefinition>,
): Generator<Effect.Effect<unknown, unknown, unknown>, CompiledSlot[]> {
  const compiled: CompiledSlot[] = [];
  for (const name of names ?? []) {
    const definition = definitions.get(name);
    if (!definition) {
      continue;
    }
    const instance = (yield* container.resolve(definition.module)) as SlotModule;
    compiled.push({
      module: definition.module,
      definition,
      instance,
      view: definition.container(instance),
    });
  }
  return compiled;
}

/** Everything resolved at startup: every page, and every layout by module. */
export interface CompiledUi {
  readonly pages: ReadonlyMap<ModuleClass, CompiledPage>;
  readonly layouts: ReadonlyMap<ModuleClass, CompiledLayout>;
}

/**
 * Resolves every page, layout and slot once, at startup, through the UI module's view: it
 * imports every route, so one view reaches all of them. A request then only reads.
 */
export function compileUi(plan: UiPlan, container: DIContainer) {
  return Effect.gen(function* (): Generator<Effect.Effect<unknown, unknown, unknown>, CompiledUi> {
    const layouts = new Map<ModuleClass, CompiledLayout>();
    for (const [module, definition] of plan.layouts) {
      const instance = (yield* container.resolve(module)) as LayoutModule;
      const view = definition.container(instance);
      layouts.set(module, {
        module,
        definition,
        instance,
        view,
        slots: yield* compileSlots(definition.slots, container, plan.slots),
      });
    }
    const pages = new Map<ModuleClass, CompiledPage>();
    for (const { page } of plan.routes) {
      const definition = plan.pages.get(page)!;
      const instance = (yield* container.resolve(page)) as PageModule;
      const view = definition.container(instance);
      pages.set(page, {
        module: page,
        definition,
        instance,
        view,
        slots: yield* compileSlots(definition.slots, container, plan.slots),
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
  });
}
