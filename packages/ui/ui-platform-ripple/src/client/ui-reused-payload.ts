import { levelKey } from "@efkit/ui-platform";
import type { HeldLevel } from "./ui-held-levels.js";
import type { Payload } from "./ui-payload.js";

/**
 * A payload whose reused pages carry what the browser held of them: the server left their data
 * out, because it was told the browser has it.
 */
export function reusedPayload(payload: Payload, held: ReadonlyMap<string, HeldLevel>): Payload {
  const { reused } = payload;
  if (!reused) {
    return payload;
  }
  const search = new URL(payload.context.url).search;
  let slots = payload.slots;
  /** What the browser held for a page the server skipped; nothing for one it loaded. */
  const kept = (path: string, params: Payload["params"]): HeldLevel | undefined => {
    const key = levelKey(path, params, search);
    if (!reused.includes(key)) {
      return undefined;
    }
    const level = held.get(key);
    if (!level) {
      throw new Error(`The page ${path} was reused but the browser no longer holds it`);
    }
    slots = { ...slots, ...level.slots };
    return level;
  };
  const background = payload.background && kept(payload.background.path, payload.background.params);
  const page = kept(payload.path, payload.params);
  return {
    ...payload,
    ...(payload.background && background
      ? { background: { ...payload.background, data: background.data } }
      : {}),
    data: page ? page.data : payload.data,
    slots,
  };
}
