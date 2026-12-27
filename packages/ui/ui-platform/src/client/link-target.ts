import { anchorTarget } from "./anchor-target.js";

/** The address a click on a link asks the router to open, or `undefined` when the browser must handle it. */
export function linkTarget(event: MouseEvent, location: Location): URL | undefined {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return undefined;
  }
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  for (const node of path) {
    const element = node as Element | null;
    if (element && typeof element.matches === "function" && element.matches("a[href]")) {
      return anchorTarget(element, location);
    }
  }
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  return anchor ? anchorTarget(anchor, location) : undefined;
}
