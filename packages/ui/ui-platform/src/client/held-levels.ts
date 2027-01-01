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
  const { background } = payload;
  for (const level of [
    ...(background
      ? [{ ...background, query: new URL(background.address, payload.context.url).search }]
      : []),
    { path: payload.path, params: payload.params, data: payload.data, query: search },
  ]) {
    const page = plan.routes.find(({ route }) => route === level.path)?.page;
    if (page) {
      const key = levelKey(level.path, level.params, level.query);
      held.set(key, { data: level.data, slots: slotsOf(page), volatile: volatile.has(key) });
    }
  }
  return held;
}
