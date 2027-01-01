import type { UiPlan } from "../services/ui-server.js";
import type { HeldLevel } from "./held-levels.js";
import type { Payload } from "./payload.js";
import { levelKey } from "../router/level-key.js";
import { layoutKey } from "./layout-key.js";
import { layoutsOf } from "./layouts-of.js";

/**
 * A payload whose reused pages and layouts carry what the browser held of them: the server left
 * their data out, because it was told the browser has it, or because its validator matched.
 */
export function reusedPayload(
  plan: UiPlan,
  payload: Payload,
  held: ReadonlyMap<string, HeldLevel>,
): Payload {
  const { reused, sameLayouts } = payload;
  if (!reused && !sameLayouts) {
    return payload;
  }
  const search = new URL(payload.context.url).search;
  let slots = payload.slots;
  const take = (key: string, what: string): HeldLevel => {
    const level = held.get(key);
    if (!level) {
      throw new Error(`${what} was reused but the browser no longer holds it`);
    }
    slots = { ...slots, ...level.slots };
    return level;
  };
  /** What the browser held for a page the server skipped; nothing for one it sent. */
  const kept = (path: string, params: Payload["params"], query = search): HeldLevel | undefined => {
    const key = levelKey(path, params, query);
    return reused?.includes(key) ? take(key, `The page ${path}`) : undefined;
  };
  const parents = [...payload.parents];
  layoutsOf(plan, payload).forEach((layout, index) => {
    const path = plan.layouts.get(layout)!.path;
    if (sameLayouts?.includes(path)) {
      parents[index] = take(layoutKey(path), `The layout ${path}`).data;
    }
  });
  const background =
    payload.background &&
    kept(
      payload.background.path,
      payload.background.params,
      new URL(payload.background.address, payload.context.url).search,
    );
  const page = kept(payload.path, payload.params);
  return {
    ...payload,
    parents,
    ...(payload.background && background
      ? { background: { ...payload.background, data: background.data } }
      : {}),
    data: page ? page.data : payload.data,
    slots,
  };
}
