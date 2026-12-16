import type { PageProps } from "@efkit/ui-platform";
import type { UiRouter } from "./ui-router.js";

/** The router a page reads while the server renders it: where the request is, and no way to move. */
export function serverRouter(page: Pick<PageProps, "context" | "params">): UiRouter {
  const url = new URL(page.context.url);
  const moves = () => {
    throw new Error("The server renders one page: navigate from an event handler in the browser");
  };
  return {
    url,
    params: page.params,
    query: url.searchParams,
    navigate: moves,
    refresh: moves,
    back: moves,
    forward: moves,
  };
}
