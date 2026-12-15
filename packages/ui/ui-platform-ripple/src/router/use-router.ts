import type { UiRouter } from "../services/ui-router.js";
import { UiRouterContext } from "../services/ui-router-context.js";

/**
 * The router of the page a component is rendered in. On the server it reports the request and
 * cannot move; in the browser it also navigates, and its `url`, `params` and `query` are reactive.
 */
export function useRouter(): UiRouter {
  return UiRouterContext.get();
}
