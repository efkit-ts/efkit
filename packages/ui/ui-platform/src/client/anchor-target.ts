/**
 * The address a link asks the router to open, or `undefined` when the browser must handle it:
 * another origin, a new tab or window, a download, a hash on the page already shown, or a link
 * marked `data-efkit-reload`.
 */
export function anchorTarget(anchor: Element, location: Location): URL | undefined {
  if (
    (anchor.getAttribute("target") ?? "_self") !== "_self" ||
    anchor.hasAttribute("download") ||
    anchor.hasAttribute("data-efkit-reload") || // NOSONAR: anchor is Element; dataset needs HTMLElement
    anchor.getAttribute("rel")?.split(/\s+/).includes("external")
  ) {
    return undefined;
  }
  const target = new URL(anchor.getAttribute("href")!, location.href);
  const samePage = target.pathname === location.pathname && target.search === location.search;
  return target.origin !== location.origin || (samePage && target.hash !== "") ? undefined : target;
}
