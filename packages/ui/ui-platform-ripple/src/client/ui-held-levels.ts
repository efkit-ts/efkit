import { levelKey } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";

/** What the browser holds of one page: what its `load()` returned, and its slots'. */
export interface HeldLevel {
  readonly data: unknown;
  readonly slots: Readonly<Record<string, unknown>>;
}

/**
 * The pages a payload carries data for, by the key the server reads from `reuseHeader`. A page
 * whose `load()` read the request is left out: the next request would not give the same data.
 */
export function heldLevels(payload: Payload): ReadonlyMap<string, HeldLevel> {
  if (payload.error) {
    return new Map();
  }
  const search = new URL(payload.context.url).search;
  const layouts = payload.parents.length;
  const levels = [
    ...(payload.host ? [payload.host] : []),
    { path: payload.path, params: payload.params, data: payload.data },
  ];
  const volatile = new Set(payload.volatile);
  const held = new Map<string, HeldLevel>();
  levels.forEach((level, index) => {
    const key = levelKey(level.path, level.params, search);
    if (!volatile.has(key)) {
      held.set(key, {
        data: level.data,
        slots: Object.fromEntries(
          (payload.slotNames?.[layouts + index] ?? []).map((name) => [name, payload.slots[name]]),
        ),
      });
    }
  });
  return held;
}
