import { uiActionsPath, uiPageHeader } from "@efkit/ui-platform";
import { rippleRpcPath } from "../lib/ripple-rpc-path.js";

/**
 * Routes Ripple's server-function calls to the platform's route and tags them with the page the
 * browser is on; returns what restores fetch. Other requests pass through.
 */
export function trackUiPage(fetcher: typeof globalThis.fetch = globalThis.fetch): () => void {
  const routed: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(rippleRpcPath)) {
      return fetcher(input, init);
    }
    const target = `${uiActionsPath}${url.slice(rippleRpcPath.length)}`;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    headers.set(uiPageHeader, globalThis.location.pathname);
    const request =
      input instanceof Request ? new Request(new URL(target, input.url), input) : target;
    return fetcher(request, { ...init, headers });
  };
  globalThis.fetch = routed;
  return () => {
    globalThis.fetch = fetcher;
  };
}
