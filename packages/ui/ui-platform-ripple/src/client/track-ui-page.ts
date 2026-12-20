import { actionsPath, pageHeader, refreshHeader } from "@efkit/ui-platform";
import { rippleRpcPath } from "../lib/ripple-rpc-path.js";

const addressOf = (target: URL | Request): string =>
  target instanceof URL ? target.href : target.url;

/**
 * Routes the calls of `useServerAction`, which Ripple sends to its own path, to the platform's
 * route, and tags them with the page the browser is on; returns what restores fetch. Other
 * requests pass through. An action that called `refresh` has its answer held until `refresh` has
 * shown the page again, so what the action changed and what the page shows agree when the call
 * settles.
 */
export function trackPage(
  fetcher: typeof globalThis.fetch = globalThis.fetch,
  refresh?: () => Promise<void>,
): () => void {
  const routed: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : addressOf(input);
    if (!url.startsWith(rippleRpcPath)) {
      return fetcher(input, init);
    }
    const target = `${actionsPath}${url.slice(rippleRpcPath.length)}`;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    headers.set(pageHeader, globalThis.location.pathname);
    const request =
      input instanceof Request ? new Request(new URL(target, input.url), input) : target;
    return fetcher(request, { ...init, headers }).then(async (response) => {
      if (response.headers.has(refreshHeader)) {
        await refresh?.();
      }
      return response;
    });
  };
  globalThis.fetch = routed;
  return () => {
    globalThis.fetch = fetcher;
  };
}
