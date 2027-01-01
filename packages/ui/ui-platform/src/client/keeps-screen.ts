import type { Payload } from "./payload.js";

/** The page a payload leaves on screen: the page behind its slot page, or the page itself. */
const screenOf = (payload: Payload) => payload.background ?? payload;

/**
 * Whether a navigation only opens, switches or closes a slot page: the page on screen stays, so
 * the window keeps its scroll position.
 */
export function keepsScreen(shown: Payload, next: Payload): boolean {
  if (shown.background === undefined && next.background === undefined) {
    return false;
  }
  const before = screenOf(shown);
  const after = screenOf(next);
  const names = Object.keys(before.params);
  return (
    before.path === after.path &&
    names.length === Object.keys(after.params).length &&
    names.every((name) => before.params[name] === after.params[name])
  );
}
