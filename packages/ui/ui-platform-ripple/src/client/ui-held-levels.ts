import type { UiPlan } from "@efkit/ui-platform";
import { levelKey } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";
import { slotNamesOf } from "./ui-slot-names.js";

/** What the browser holds of one page: what its `load()` returned, and its slots'. */
export interface HeldLevel {
  readonly data: unknown;
  readonly slots: Readonly<Record<string, unknown>>;
}

/**
 * The pages a payload carries data for, by the key the server reads from `reuseHeader`. A page
 * whose `load()` read the request is left out: the next request would not give the same data.
 */
export function heldLevels(plan: UiPlan, payload: Payload): ReadonlyMap<string, HeldLevel> {
  if (payload.error) {
    return new Map();
  }
  const search = new URL(payload.context.url).search;
  const levels = [
    ...(payload.background ? [payload.background] : []),
    { path: payload.path, params: payload.params, data: payload.data },
  ];
  const volatile = new Set(payload.volatile);
  const held = new Map<string, HeldLevel>();
  for (const level of levels) {
    const key = levelKey(level.path, level.params, search);
    const page = plan.routes.find(({ route }) => route === level.path)?.page;
    if (!volatile.has(key) && page) {
      held.set(key, {
        data: level.data,
        slots: Object.fromEntries(
          slotNamesOf(plan, page).map((name) => [name, payload.slots[name]]),
        ),
      });
    }
  }
  return held;
}
