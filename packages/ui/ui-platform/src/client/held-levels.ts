import type { UiPlan } from "../services/ui-server.js";
import type { Payload } from "./payload.js";
import { levelKey } from "../router/level-key.js";
import { layoutKey } from "./layout-key.js";
import { layoutsOf } from "./layouts-of.js";
import { slotNamesOf } from "./slot-names.js";

/** What the browser holds of one page or layout: what its `handle()` returned, and its slots'. */
export interface HeldLevel {
  readonly data: unknown;
  readonly slots: Readonly<Record<string, unknown>>;
  /** Its `handle()` read the request: the server must run it again, but may leave out equal data. */
  readonly volatile: boolean;
}

/** The pages and layouts a payload carries data for, by the key the server reads from `reuseHeader`. */
export function heldLevels(plan: UiPlan, payload: Payload): ReadonlyMap<string, HeldLevel> {
  const held = new Map<string, HeldLevel>();
  if (payload.error) {
    return held;
  }
  const search = new URL(payload.context.url).search;
  const volatile = new Set(payload.volatile);
  const slotsOf = (module: Parameters<typeof slotNamesOf>[1]) =>
    Object.fromEntries(slotNamesOf(plan, module).map((name) => [name, payload.slots[name]]));
  layoutsOf(plan, payload).forEach((layout, index) => {
    const path = plan.layouts.get(layout)!.path;
    held.set(layoutKey(path), {
      data: payload.parents[index],
      slots: slotsOf(layout),
      volatile: true,
    });
  });
  for (const level of [
    ...(payload.background ? [payload.background] : []),
    { path: payload.path, params: payload.params, data: payload.data },
  ]) {
    const page = plan.routes.find(({ route }) => route === level.path)?.page;
    if (page) {
      held.set(levelKey(level.path, level.params, search), {
        data: level.data,
        slots: slotsOf(page),
        volatile: volatile.has(levelKey(level.path, level.params, search)),
      });
    }
  }
  return held;
}
