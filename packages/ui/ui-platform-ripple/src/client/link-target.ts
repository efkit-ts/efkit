/**
 * The address a click on a link asks the router to open, or `undefined` when the browser must
 * handle it: another origin, a new tab or window, a download, a modified click, a hash on the
 * page already shown, or a link marked `data-efkit-reload`.
 */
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
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  if (
    !anchor ||
    (anchor.getAttribute("target") ?? "_self") !== "_self" ||
    anchor.hasAttribute("download") ||
    anchor.hasAttribute("data-efkit-reload") ||
    anchor.getAttribute("rel")?.split(/\s+/).includes("external")
  ) {
    return undefined;
  }
  const target = new URL(anchor.getAttribute("href")!, location.href);
  const samePage = target.pathname === location.pathname && target.search === location.search;
  return target.origin !== location.origin || (samePage && target.hash !== "") ? undefined : target;
}
